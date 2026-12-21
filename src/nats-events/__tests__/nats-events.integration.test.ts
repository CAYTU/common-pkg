import { vi } from "vitest";
import {
  AckPolicy,
  DeliverPolicy,
  JSONCodec,
  NatsConnection,
  StorageType,
} from "nats";
import { InvalidEventError, Listener, Message } from "../listener";
import { Subjects } from "../subjects";
import {
  connectAndSetup,
  DEAD_LETTER_STREAM_NAME,
  EVENTS_STREAM_NAME,
} from "../setup";

const integration = process.env.NATS_TEST_URL ? describe : describe.skip;
const codec = JSONCodec();

async function until(predicate: () => boolean | Promise<boolean>) {
  const deadline = Date.now() + 5_000;
  while (!(await predicate())) {
    if (Date.now() > deadline)
      throw new Error("Timed out waiting for JetStream");
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
}

interface TestEvent {
  subject: Subjects.TaskCreated;
  data: { id: string };
}

integration("Listener against NATS 2.10", () => {
  let nc: NatsConnection;

  beforeEach(async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const clients = await connectAndSetup({
      servers: process.env.NATS_TEST_URL!,
      name: "listener-integration",
    });
    nc = clients.nc;
    const jsm = await nc.jetstreamManager();
    for (const name of [
      "migration-task-created",
      "failing-task-created",
      "slow-task-created",
      "large-task-created",
      "generation-task-created",
    ]) {
      try {
        await jsm.consumers.delete(EVENTS_STREAM_NAME, name);
      } catch (error) {
        if ((error as { code?: string }).code !== "404") throw error;
      }
    }
    await jsm.streams.purge(EVENTS_STREAM_NAME);
    await jsm.streams.purge(DEAD_LETTER_STREAM_NAME);
  });

  afterEach(async () => {
    await nc?.close();
    vi.restoreAllMocks();
  });

  it("updates an unlimited durable without replaying acknowledged events", async () => {
    const jsm = await nc.jetstreamManager();
    const durable = "migration-task-created";
    await jsm.consumers.add(EVENTS_STREAM_NAME, {
      durable_name: durable,
      ack_policy: AckPolicy.Explicit,
      deliver_policy: DeliverPolicy.All,
      filter_subject: Subjects.TaskCreated,
      ack_wait: 5_000_000_000,
      max_deliver: -1,
    });
    const js = nc.jetstream();
    await js.publish(
      Subjects.TaskCreated,
      codec.encode({ id: "already-handled" }),
    );
    const consumer = await js.consumers.get(EVENTS_STREAM_NAME, durable);
    const first = await consumer.next();
    await first!.ackAck();
    const handled: string[] = [];

    class MigrationListener extends Listener<TestEvent> {
      subject: Subjects.TaskCreated = Subjects.TaskCreated;
      queueGroupName = "migration";
      onMessage(data: TestEvent["data"], msg: Message) {
        handled.push(data.id);
        msg.ack();
      }
    }

    await new MigrationListener(nc).listen();
    const info = await jsm.consumers.info(EVENTS_STREAM_NAME, durable);
    expect(info.config.max_deliver).toBe(10);
    expect(info.config.ack_wait).toBe(30_000_000_000);
    await js.publish(Subjects.TaskCreated, codec.encode({ id: "new" }));
    await until(() => handled.length === 1);
    expect(handled).toEqual(["new"]);
  });

  it("contains async rejection and stops after ten deliveries with a persisted diagnostic", async () => {
    const deliveries: number[] = [];
    class FailingListener extends Listener<TestEvent> {
      subject: Subjects.TaskCreated = Subjects.TaskCreated;
      queueGroupName = "failing";
      protected ackWait = 50;
      protected get retryDelays() {
        return [50, 50, 50, 50];
      }
      async onMessage(_data: TestEvent["data"], msg: Message) {
        deliveries.push(msg.info.deliveryCount);
        await Promise.resolve();
        throw new Error("poison event");
      }
    }

    await new FailingListener(nc).listen();
    await nc
      .jetstream()
      .publish(Subjects.TaskCreated, codec.encode({ id: "poison" }));
    const jsm = await nc.jetstreamManager();
    await until(
      async () =>
        (await jsm.streams.info(DEAD_LETTER_STREAM_NAME)).state.messages === 2,
    );
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(deliveries).toEqual([1, 2, 3, 4, 5, 6, 7, 8, 9, 10]);
    const diagnostic = await jsm.streams.getMessage(DEAD_LETTER_STREAM_NAME, {
      last_by_subj: "dead-letter.failing-task-created",
    });
    expect(codec.decode(diagnostic.data)).toMatchObject({
      error: "poison event",
      deliveryCount: 10,
    });
    const info = await jsm.consumers.info(
      EVENTS_STREAM_NAME,
      "failing-task-created",
    );
    expect(info.num_ack_pending).toBe(0);
  });

  it("preserves accepted payloads whose base64 diagnostic would exceed max_payload", async () => {
    class LargeListener extends Listener<TestEvent> {
      subject: Subjects.TaskCreated = Subjects.TaskCreated;
      queueGroupName = "large";
      protected validate(): void {
        throw new InvalidEventError("invalid event");
      }
      onMessage() {
        throw new Error("Handler must not run");
      }
    }
    await new LargeListener(nc).listen();
    const original = codec.encode({
      id: "x".repeat(
        nc.info!.max_payload - codec.encode({ id: "" }).byteLength,
      ),
    });
    await nc.jetstream().publish(Subjects.TaskCreated, original);
    const jsm = await nc.jetstreamManager();
    await until(
      async () =>
        (await jsm.streams.info(DEAD_LETTER_STREAM_NAME)).state.messages === 2,
    );
    const stored = await jsm.streams.getMessage(DEAD_LETTER_STREAM_NAME, {
      last_by_subj: "dead-letter.large-task-created",
    });
    const diagnostic = codec.decode(stored.data) as {
      payloadSequence: number;
      payloadSubject: string;
    };
    const payload = await jsm.streams.getMessage(DEAD_LETTER_STREAM_NAME, {
      seq: diagnostic.payloadSequence,
    });
    expect(payload.subject).toBe(diagnostic.payloadSubject);
    expect(original.byteLength).toBe(nc.info!.max_payload);
    expect(Buffer.from(payload.data).equals(Buffer.from(original))).toBe(true);
    await until(
      async () =>
        (await jsm.consumers.info(EVENTS_STREAM_NAME, "large-task-created"))
          .num_ack_pending === 0,
    );
  });

  it("keeps diagnostics distinct after the source stream sequence resets", async () => {
    class GenerationListener extends Listener<TestEvent> {
      subject: Subjects.TaskCreated = Subjects.TaskCreated;
      queueGroupName = "generation";
      protected validate(): void {
        throw new InvalidEventError("invalid event");
      }
      onMessage() {
        throw new Error("Handler must not run");
      }
    }
    const jsm = await nc.jetstreamManager();
    await jsm.streams.delete(EVENTS_STREAM_NAME);
    await jsm.streams.add({
      name: EVENTS_STREAM_NAME,
      subjects: ["*"],
      storage: StorageType.Memory,
    });
    await new GenerationListener(nc).listen();
    const first = await nc
      .jetstream()
      .publish(Subjects.TaskCreated, codec.encode({ id: "first" }));
    await until(
      async () =>
        (await jsm.streams.info(DEAD_LETTER_STREAM_NAME)).state.messages === 2,
    );
    const originalDiagnostic = await jsm.streams.getMessage(
      DEAD_LETTER_STREAM_NAME,
      { last_by_subj: "dead-letter.generation-task-created" },
    );
    const originalMetadata = codec.decode(originalDiagnostic.data) as {
      timestampNanos: number;
    };
    await nc.close();
    const clients = await connectAndSetup({
      servers: process.env.NATS_TEST_URL!,
      name: "listener-second-generation",
    });
    nc = clients.nc;
    const manager = await nc.jetstreamManager();
    await manager.streams.delete(EVENTS_STREAM_NAME);
    await manager.streams.add({
      name: EVENTS_STREAM_NAME,
      subjects: ["*"],
      storage: StorageType.Memory,
    });
    await new GenerationListener(nc).listen();
    const second = await nc
      .jetstream()
      .publish(Subjects.TaskCreated, codec.encode({ id: "second" }));
    expect(second.seq).toBe(first.seq);
    await until(
      async () =>
        (await manager.streams.info(DEAD_LETTER_STREAM_NAME)).state.messages ===
        4,
    );
    const latest = await manager.streams.getMessage(DEAD_LETTER_STREAM_NAME, {
      last_by_subj: "dead-letter.generation-task-created",
    });
    const metadata = codec.decode(latest.data) as {
      timestampNanos: number;
      payloadSequence: number;
    };
    expect(metadata.timestampNanos).not.toBe(originalMetadata.timestampNanos);
    const copy = await manager.streams.getMessage(DEAD_LETTER_STREAM_NAME, {
      seq: metadata.payloadSequence,
    });
    expect(codec.decode(copy.data)).toEqual({ id: "second" });
  });

  it("keeps slow handlers alive without redelivering them", async () => {
    let deliveries = 0;
    let completed = false;
    class SlowListener extends Listener<TestEvent> {
      subject: Subjects.TaskCreated = Subjects.TaskCreated;
      queueGroupName = "slow";
      protected ackWait = 100;
      async onMessage(_data: TestEvent["data"], msg: Message) {
        deliveries++;
        await new Promise((resolve) => setTimeout(resolve, 350));
        msg.ack();
        completed = true;
      }
    }

    await new SlowListener(nc).listen();
    await nc
      .jetstream()
      .publish(Subjects.TaskCreated, codec.encode({ id: "slow" }));
    await until(() => completed);
    await new Promise((resolve) => setTimeout(resolve, 150));
    expect(deliveries).toBe(1);
  });
});
