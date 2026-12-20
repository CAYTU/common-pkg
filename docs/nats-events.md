# JetStream listeners

`connectAndSetup` provisions the `EVENTS` stream and the file-backed `DEAD_LETTERS` stream. The server must enable JetStream file storage before services start with this package. Persistent storage for the server's JetStream directory keeps diagnostics across container replacement. Ordinary events retain their memory-storage policy unless the connection options override it.

## Handler contract

A listener awaits `onMessage`, which can return `void` or `Promise<void>`. Handlers acknowledge successful work and intentional no-ops. They propagate failures to the shared listener, which logs the error and sends a delayed negative acknowledgment. Returning without acknowledging also triggers retry; this covers handlers that catch an error but leave the message unsettled. Explicit acknowledgments, negative acknowledgments, and termination decisions remain authoritative, including when the handler subsequently throws.

Each listener instance pulls one message at a time. Other instances sharing the durable consumer can process messages concurrently. Pulling after the previous handler finishes prevents buffered messages from exhausting their acknowledgment timeout before processing starts.

Consumers allow ten total deliveries. The initial acknowledgment timeout is 30 seconds. Retry delays are 30 seconds, one minute, two minutes, and five minutes, with five minutes repeated for later attempts. In-progress acknowledgments extend the timeout every ten seconds while a handler runs. Existing durable consumers receive updated retry settings in place, preserving their acknowledgment position. Lookup failures other than a missing consumer fail startup.

Malformed JSON and non-object payloads are invalid events. A subclass can override the protected `validate(data)` method and throw `InvalidEventError` to reject fields before database access. Invalid events are copied for inspection and terminated without exhausting every attempt. Other errors retry until the tenth delivery.

These guarantees do not provide exactly-once processing. Database changes and downstream publications must remain safe under repeated delivery.

## Diagnostic records

Before terminating an invalid event or a failing tenth delivery, the listener publishes two records into `DEAD_LETTERS`:

1. The original bytes at `dead-letter.<consumer>.payload.<source-sequence>.<source-timestamp>`. This record has no extra headers or payload envelope, allowing an original message at the server's payload limit to fit unchanged.
2. JSON metadata at `dead-letter.<consumer>`. The metadata includes the original subject, stream, consumer, sequence, timestamp in nanoseconds, delivery count, error message, failure time, and the stored payload's stream, subject, and sequence (`payloadStream`, `payloadSubject`, `payloadSequence`).

The source delivery is terminated only after both publications succeed. Metadata deduplication includes the original timestamp as well as stream, consumer, and sequence. A new event remains distinct if its memory-backed source stream restarts and reuses a sequence. Retrying diagnostic publication can leave multiple raw payload copies; each metadata record references the copy stored for that publication.

The diagnostic stream retains records for up to 30 days and has a 256 MiB total size limit. Both payload and metadata records are subject to expiration and eviction. Its dotted subjects are separate from the single-token subjects in `EVENTS`, preventing ordinary event consumers from ingesting diagnostic records.

Inspect metadata and retrieve its original payload using a NATS CLI configured for the target server:

```sh
nats stream info DEAD_LETTERS
nats stream get DEAD_LETTERS <metadata-sequence>
nats stream get DEAD_LETTERS <payloadSequence>
```

If either diagnostic publication fails, the listener logs the failure and leaves the source unacknowledged. The server still enforces the maximum delivery count. Worker crashes, explicit handler negative acknowledgments, and unavailable diagnostic storage can therefore exhaust delivery without complete diagnostic metadata. JetStream maximum-delivery advisories identify the original stream and sequence for inspection while source retention permits it.

Correct the underlying failure before republishing an original payload. Republishing creates a new delivery for every matching consumer. Use JetStream stream snapshots for consistent diagnostic backups rather than tar archives of a live file store.

## Validation

```sh
yarn test --runInBand
yarn test:types
yarn build
yarn format:check
```

Real-server tests require a dedicated NATS 2.10 JetStream instance with file storage. They purge the `EVENTS` and `DEAD_LETTERS` streams and recreate source streams and test consumers. The test URL must identify an isolated server containing no application data.

```sh
NATS_TEST_URL=nats://127.0.0.1:4222 yarn jest --runInBand src/nats-events/__tests__/nats-events.integration.test.ts
```

The main-branch release workflow assigns the next patch version and publishes the package. Deploy the NATS storage configuration before starting services on the released package, then update service dependencies and lockfiles from the registry artifact.
