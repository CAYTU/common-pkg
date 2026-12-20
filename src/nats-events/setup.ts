import {
  connect,
  ConnectionOptions,
  NatsConnection,
  JetStreamClient,
  AckPolicy,
  DeliverPolicy,
  RetentionPolicy,
  StorageType,
  StreamConfig,
} from "nats";

export const EVENTS_STREAM_NAME = "EVENTS";
export const DEAD_LETTER_STREAM_NAME = "DEAD_LETTERS";
export const DEAD_LETTER_SUBJECT_PREFIX = "dead-letter";
// Event subjects use ':' within one NATS token. '*' excludes both JetStream
// control subjects and the dotted dead-letter subjects.
export const EVENTS_STREAM_SUBJECTS = ["*"];

export interface CaytuNatsClients {
  nc: NatsConnection;
  js: JetStreamClient;
  close: () => Promise<void>;
}

export interface CaytuNatsConnectOptions {
  servers: string | string[];
  name: string;
  extra?: Partial<ConnectionOptions>;
  stream?: Partial<StreamConfig>;
}

export async function connectAndSetup(
  opts: CaytuNatsConnectOptions,
): Promise<CaytuNatsClients> {
  const nc = await connect({
    servers: opts.servers,
    name: opts.name,
    reconnect: true,
    maxReconnectAttempts: -1,
    reconnectTimeWait: 2_000,
    ...(opts.extra ?? {}),
  });

  try {
    const jsm = await nc.jetstreamManager();
    const desired: Partial<StreamConfig> = {
      name: EVENTS_STREAM_NAME,
      subjects: EVENTS_STREAM_SUBJECTS,
      storage: StorageType.Memory,
      retention: RetentionPolicy.Limits,
      max_age: 24 * 60 * 60 * 1_000_000_000, // 24h in ns
      max_msgs_per_subject: 10_000,
      ...(opts.stream ?? {}),
    };
    try {
      await jsm.streams.info(EVENTS_STREAM_NAME);
      await jsm.streams.update(EVENTS_STREAM_NAME, desired);
    } catch (err) {
      if ((err as { code?: string }).code !== "404") throw err;
      await jsm.streams.add(desired as StreamConfig);
    }

    const deadLetters: Partial<StreamConfig> = {
      name: DEAD_LETTER_STREAM_NAME,
      subjects: [`${DEAD_LETTER_SUBJECT_PREFIX}.>`],
      storage: StorageType.File,
      retention: RetentionPolicy.Limits,
      max_age: 30 * 24 * 60 * 60 * 1_000_000_000,
      max_bytes: 256 * 1024 * 1024,
    };
    try {
      await jsm.streams.info(DEAD_LETTER_STREAM_NAME);
    } catch (err) {
      if ((err as { code?: string }).code !== "404") throw err;
      await jsm.streams.add(deadLetters as StreamConfig);
    }

    return {
      nc,
      js: nc.jetstream(),
      close: () => nc.drain(),
    };
  } catch (err) {
    await nc.close();
    throw err;
  }
}

export { AckPolicy, DeliverPolicy, RetentionPolicy, StorageType };
