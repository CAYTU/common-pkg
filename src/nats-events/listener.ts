import {
  AckPolicy,
  DeliverPolicy,
  JsMsg,
  JSONCodec,
  NatsConnection,
  Consumer,
  ConsumerMessages,
} from "nats";
import { Subjects } from "./subjects";
import { DEAD_LETTER_SUBJECT_PREFIX, EVENTS_STREAM_NAME } from "./setup";

interface Event {
  subject: Subjects;
  data: unknown;
}

const codec = JSONCodec();
const MAX_DELIVERIES = 10;

export type Message = JsMsg;

export class InvalidEventError extends Error {}

export abstract class Listener<T extends Event> {
  abstract subject: T["subject"];
  abstract queueGroupName: string;
  abstract onMessage(data: T["data"], msg: Message): Promise<void> | void;

  protected ackWait = 30_000;
  private messages?: ConsumerMessages;

  protected get retryDelays(): number[] {
    return [this.ackWait, 60_000, 120_000, 300_000];
  }

  constructor(private nc: NatsConnection) {}

  protected validate(_data: T["data"]): void {}

  async listen(): Promise<void> {
    const js = this.nc.jetstream();
    const jsm = await this.nc.jetstreamManager();
    const durable = sanitiseDurableName(
      `${this.queueGroupName}--${this.subject}`,
    );
    const retryConfig = {
      ack_wait: this.ackWait * 1_000_000,
      max_deliver: MAX_DELIVERIES,
      backoff: this.retryDelays.map((ms) => ms * 1_000_000),
    };

    try {
      await jsm.consumers.info(EVENTS_STREAM_NAME, durable);
    } catch (err) {
      if ((err as { code?: string }).code !== "404") throw err;
      // add is idempotent for replicas starting with the same configuration.
      await jsm.consumers.add(EVENTS_STREAM_NAME, {
        durable_name: durable,
        deliver_policy: DeliverPolicy.All,
        ack_policy: AckPolicy.Explicit,
        filter_subject: this.subject,
        ...retryConfig,
      });
    }
    await jsm.consumers.update(EVENTS_STREAM_NAME, durable, retryConfig);

    const consumer = await js.consumers.get(EVENTS_STREAM_NAME, durable);
    void this.nc
      .closed()
      .then(() => this.messages?.close())
      .catch((err) => {
        console.error(`[Listener:${this.queueGroupName}] close error:`, err);
      });
    void this.consume(consumer).catch((err) => {
      console.error(
        `[Listener:${this.queueGroupName}] consumption stopped:`,
        err,
      );
    });
  }

  private async consume(consumer: Consumer): Promise<void> {
    while (!this.nc.isClosed()) {
      try {
        // Pull only after the previous handler settles so buffered messages do
        // not exhaust their acknowledgment timeout before processing starts.
        this.messages = await consumer.fetch({
          max_messages: 1,
          expires: 30_000,
        });
        for await (const msg of this.messages) {
          await this.handle(msg);
        }
      } catch (err) {
        if (this.nc.isClosed()) return;
        console.error(
          `[Listener:${this.queueGroupName}] consumption error:`,
          err,
        );
        await new Promise((resolve) => setTimeout(resolve, 1_000));
      }
    }
  }

  private async handle(msg: Message): Promise<void> {
    let settled = false;
    // Handlers own acknowledgment decisions; observing them prevents a second
    // settlement and makes silent returns retryable.
    const message = new Proxy(msg, {
      get(target, key) {
        const value = Reflect.get(target, key);
        if (typeof value !== "function") return value;
        return (...args: unknown[]) => {
          const result = Reflect.apply(value, target, args);
          if (["ack", "ackAck", "nak", "term", "next"].includes(String(key))) {
            settled = true;
          }
          return result;
        };
      },
    });
    const progress = setInterval(
      () => {
        if (settled) return;
        try {
          msg.working();
        } catch (err) {
          console.error(
            `[Listener:${this.queueGroupName}] progress error:`,
            err,
          );
        }
      },
      Math.max(1, Math.floor(this.ackWait / 3)),
    );
    progress.unref();

    try {
      try {
        const data = this.parser(msg);
        this.validate(data);
        await this.onMessage(data, message);
        if (!settled)
          throw new Error("Handler returned without settling message");
      } catch (err) {
        console.error(
          `[Listener:${this.queueGroupName}] error on '${this.subject}':`,
          err,
        );
        if (settled) return;
        if (
          err instanceof InvalidEventError ||
          msg.info.deliveryCount >= MAX_DELIVERIES
        ) {
          await this.deadLetter(msg, err);
          msg.term();
        } else {
          msg.nak(this.retryDelay(msg.info.deliveryCount));
        }
      }
    } finally {
      clearInterval(progress);
    }
  }

  private retryDelay(deliveryCount: number): number {
    const delays = this.retryDelays;
    return delays[Math.min(Math.max(deliveryCount - 1, 0), delays.length - 1)];
  }

  private async deadLetter(msg: Message, error: unknown): Promise<void> {
    const { stream, consumer, streamSequence, deliveryCount, timestampNanos } =
      msg.info;
    const js = this.nc.jetstream();
    const payloadSubject = `${DEAD_LETTER_SUBJECT_PREFIX}.${consumer}.payload.${streamSequence}.${timestampNanos}`;
    try {
      // Copy without headers or an envelope so a source at max_payload still fits.
      const payload = await js.publish(payloadSubject, msg.data);
      await js.publish(
        `${DEAD_LETTER_SUBJECT_PREFIX}.${consumer}`,
        codec.encode({
          subject: msg.subject,
          stream,
          consumer,
          streamSequence,
          deliveryCount,
          timestampNanos,
          payloadSubject,
          payloadStream: payload.stream,
          payloadSequence: payload.seq,
          error: error instanceof Error ? error.message : String(error),
          failedAt: new Date().toISOString(),
        }),
        { msgID: `${stream}:${consumer}:${streamSequence}:${timestampNanos}` },
      );
    } catch (err) {
      // Preserve the original message when the diagnostic copy cannot be stored.
      // The server still enforces max_deliver if this is the final attempt.
      console.error(
        `[Listener:${this.queueGroupName}] dead-letter publish failed:`,
        err,
      );
      throw err;
    }
  }

  parser(msg: Message): T["data"] {
    let data: unknown;
    try {
      data = codec.decode(msg.data);
    } catch {
      throw new InvalidEventError("Event payload must be valid JSON");
    }
    if (!data || typeof data !== "object" || Array.isArray(data)) {
      throw new InvalidEventError("Event payload must be an object");
    }
    return data as T["data"];
  }
}

function sanitiseDurableName(raw: string): string {
  return raw
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/-+/g, "-")
    .slice(0, 64);
}
