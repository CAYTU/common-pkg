import { JSONCodec } from "nats";
import { Publisher } from "../publisher";
import { InvalidEventError, Listener, Message } from "../listener";
import { Subjects } from "../subjects";
import {
  DEAD_LETTER_SUBJECT_PREFIX,
  EVENTS_STREAM_NAME,
  connectAndSetup,
} from "../setup";

const codec = JSONCodec();

interface TaskCreatedEvent {
  subject: Subjects.TaskCreated;
  data: { id: string; title: string };
}

class TaskCreatedPublisher extends Publisher<TaskCreatedEvent> {
  subject: Subjects.TaskCreated = Subjects.TaskCreated;
}

class TaskCreatedListener extends Listener<TaskCreatedEvent> {
  subject: Subjects.TaskCreated = Subjects.TaskCreated;
  queueGroupName = "tasks-service";
  onMessage = jest.fn((_data, msg: Message) => msg.ack());
}

function makeMessage(deliveryCount = 1) {
  return {
    subject: Subjects.TaskCreated,
    data: codec.encode({ id: "t1", title: "hello" }),
    ack: jest.fn(),
    nak: jest.fn(),
    term: jest.fn(),
    working: jest.fn(),
    info: {
      stream: EVENTS_STREAM_NAME,
      consumer: "tasks-service-task-created",
      streamSequence: 42,
      timestampNanos: 1_700_000_000_000_000_000,
      deliveryCount,
    },
  };
}

function makeFakeNc(messages = [makeMessage()]) {
  const publish = jest.fn().mockResolvedValue({ seq: 1, stream: "EVENTS" });
  const consumerInfo = jest.fn().mockResolvedValue({});
  const consumerAdd = jest.fn().mockResolvedValue({});
  const consumerUpdate = jest.fn().mockResolvedValue({});
  let closed = false;
  const next = jest.fn(async () => {
    const msg = messages.shift();
    if (!msg) closed = true;
    return msg ?? null;
  });
  const fetch = jest.fn(async () => ({
    close: async () => {},
    [Symbol.asyncIterator]: async function* () {
      const msg = await next();
      if (msg) yield msg;
    },
  }));
  const consumerGet = jest.fn().mockResolvedValue({ fetch });
  const nc = {
    isClosed: () => closed,
    closed: () => new Promise(() => {}),
    jetstream: () => ({ publish, consumers: { get: consumerGet } }),
    jetstreamManager: async () => ({
      consumers: {
        info: consumerInfo,
        add: consumerAdd,
        update: consumerUpdate,
      },
    }),
  };

  return { nc, publish, consumerInfo, consumerAdd, consumerUpdate, next };
}

const flush = () => new Promise((resolve) => setImmediate(resolve));

beforeEach(() => {
  jest.spyOn(console, "error").mockImplementation(() => {});
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe("Publisher", () => {
  it("publishes JSON-encoded data on its subject", async () => {
    const { nc, publish } = makeFakeNc();
    await new TaskCreatedPublisher(nc as never).publish({
      id: "t1",
      title: "hello",
    });
    expect(publish).toHaveBeenCalledWith(
      "task:created",
      codec.encode({ id: "t1", title: "hello" }),
    );
  });
});

describe("Listener", () => {
  it("creates a bounded consumer when one does not exist", async () => {
    const { nc, consumerInfo, consumerAdd, consumerUpdate } = makeFakeNc();
    consumerInfo.mockRejectedValueOnce(
      Object.assign(new Error("not found"), { code: "404" }),
    );
    await new TaskCreatedListener(nc as never).listen();
    await flush();
    expect(consumerAdd).toHaveBeenCalledWith(EVENTS_STREAM_NAME, {
      durable_name: "tasks-service-task-created",
      filter_subject: "task:created",
      ack_policy: "explicit",
      deliver_policy: "all",
      ack_wait: 30_000_000_000,
      max_deliver: 10,
      backoff: [
        30_000_000_000, 60_000_000_000, 120_000_000_000, 300_000_000_000,
      ],
    });
    expect(consumerUpdate).toHaveBeenCalled();
  });

  it("updates retry settings on existing consumers without recreating them", async () => {
    const { nc, consumerAdd, consumerUpdate } = makeFakeNc();
    await new TaskCreatedListener(nc as never).listen();
    await flush();
    expect(consumerAdd).not.toHaveBeenCalled();
    expect(consumerUpdate).toHaveBeenCalledWith(
      EVENTS_STREAM_NAME,
      "tasks-service-task-created",
      expect.objectContaining({ max_deliver: 10, ack_wait: 30_000_000_000 }),
    );
  });

  it("sanitises nested subject delimiters in durable names", async () => {
    class NestedListener extends Listener<{
      subject: Subjects.OrganizationMemberRoleUpdated;
      data: { id: string };
    }> {
      subject: Subjects.OrganizationMemberRoleUpdated =
        Subjects.OrganizationMemberRoleUpdated;
      queueGroupName = "auth-service";
      onMessage(_data: { id: string }, msg: Message) {
        msg.ack();
      }
    }
    const { nc, consumerInfo, consumerAdd } = makeFakeNc();
    consumerInfo.mockRejectedValueOnce(
      Object.assign(new Error("not found"), { code: "404" }),
    );
    await new NestedListener(nc as never).listen();
    await flush();
    const [, config] = consumerAdd.mock.calls[0];
    expect(config.durable_name).not.toContain(":");
    expect(config.durable_name).toMatch(/^[a-zA-Z0-9_-]+$/);
  });

  it("propagates configuration errors instead of treating them as missing consumers", async () => {
    const { nc, consumerInfo, consumerAdd } = makeFakeNc();
    consumerInfo.mockRejectedValueOnce(new Error("permission denied"));
    await expect(new TaskCreatedListener(nc as never).listen()).rejects.toThrow(
      "permission denied",
    );
    expect(consumerAdd).not.toHaveBeenCalled();
  });

  it("parses messages and preserves handler acknowledgments", async () => {
    const msg = makeMessage();
    const { nc } = makeFakeNc([msg]);
    const listener = new TaskCreatedListener(nc as never);
    await listener.listen();
    await flush();
    expect(listener.onMessage).toHaveBeenCalledWith(
      { id: "t1", title: "hello" },
      expect.any(Object),
    );
    expect(msg.ack).toHaveBeenCalledTimes(1);
    expect(msg.nak).not.toHaveBeenCalled();
  });

  it("catches an async rejection, delays retry, and processes the next message", async () => {
    const failed = makeMessage();
    const succeeded = makeMessage();
    const { nc } = makeFakeNc([failed, succeeded]);
    const listener = new TaskCreatedListener(nc as never);
    listener.onMessage.mockImplementationOnce(async () => {
      await Promise.resolve();
      throw new Error("database unavailable");
    });
    await listener.listen();
    await flush();
    expect(failed.nak).toHaveBeenCalledWith(30_000);
    expect(succeeded.ack).toHaveBeenCalled();
  });

  it("retries a handler that returns without acknowledging, including swallowed errors", async () => {
    const msg = makeMessage(3);
    const { nc } = makeFakeNc([msg]);
    const listener = new TaskCreatedListener(nc as never);
    listener.onMessage.mockImplementationOnce(() => {});
    await listener.listen();
    await flush();
    expect(msg.nak).toHaveBeenCalledWith(120_000);
  });

  it("publishes a diagnostic copy before terminating the last delivery", async () => {
    const msg = makeMessage(10);
    const { nc, publish } = makeFakeNc([msg]);
    const listener = new TaskCreatedListener(nc as never);
    listener.onMessage.mockRejectedValueOnce(new Error("poison") as never);
    await listener.listen();
    await flush();
    expect(publish).toHaveBeenCalledWith(
      `${DEAD_LETTER_SUBJECT_PREFIX}.${msg.info.consumer}`,
      expect.any(Uint8Array),
      { msgID: "EVENTS:tasks-service-task-created:42:1700000000000000000" },
    );
    expect(publish.mock.calls[0]).toEqual([
      "dead-letter.tasks-service-task-created.payload.42.1700000000000000000",
      msg.data,
    ]);
    expect(codec.decode(publish.mock.calls[1][1])).toMatchObject({
      deliveryCount: 10,
      error: "poison",
      streamSequence: 42,
      timestampNanos: msg.info.timestampNanos,
      payloadSequence: 1,
      payloadSubject: publish.mock.calls[0][0],
    });
    expect(publish.mock.invocationCallOrder[1]).toBeLessThan(
      msg.term.mock.invocationCallOrder[0],
    );
    expect(msg.term).toHaveBeenCalledTimes(1);
    expect(msg.nak).not.toHaveBeenCalled();
  });

  it.each(["not-json", "null", "[]", "42"])(
    "terminates invalid payload %s without invoking its handler",
    async (payload) => {
      const msg = makeMessage();
      msg.data = new TextEncoder().encode(payload);
      const { nc, publish } = makeFakeNc([msg]);
      const listener = new TaskCreatedListener(nc as never);
      await listener.listen();
      await flush();
      expect(listener.onMessage).not.toHaveBeenCalled();
      expect(publish).toHaveBeenCalledTimes(2);
      expect(msg.term).toHaveBeenCalled();
    },
  );

  it("terminates schema validation failures before invoking the handler", async () => {
    class ValidatedListener extends TaskCreatedListener {
      protected validate(): void {
        throw new InvalidEventError("invalid id");
      }
    }
    const msg = makeMessage();
    const { nc } = makeFakeNc([msg]);
    const listener = new ValidatedListener(nc as never);
    await listener.listen();
    await flush();
    expect(listener.onMessage).not.toHaveBeenCalled();
    expect(msg.term).toHaveBeenCalled();
  });

  it("does not terminate when dead-letter persistence fails", async () => {
    jest.useFakeTimers();
    const msg = makeMessage(10);
    const { nc, publish } = makeFakeNc([msg]);
    publish.mockRejectedValueOnce(new Error("stream unavailable"));
    const listener = new TaskCreatedListener(nc as never);
    listener.onMessage.mockImplementationOnce(() => {
      throw new Error("poison");
    });
    await listener.listen();
    await jest.advanceTimersByTimeAsync(1_001);
    expect(msg.term).not.toHaveBeenCalled();
    expect(msg.ack).not.toHaveBeenCalled();
    expect(console.error).toHaveBeenCalledWith(
      expect.stringContaining("dead-letter publish failed"),
      expect.any(Error),
    );
    expect(jest.getTimerCount()).toBe(0);
  });

  it("keeps the source unacknowledged when diagnostic metadata cannot be stored", async () => {
    jest.useFakeTimers();
    const msg = makeMessage(10);
    const { nc, publish } = makeFakeNc([msg]);
    publish
      .mockResolvedValueOnce({ seq: 1, stream: "DEAD_LETTERS" })
      .mockRejectedValueOnce(new Error("metadata unavailable"));
    const listener = new TaskCreatedListener(nc as never);
    listener.onMessage.mockImplementationOnce(() => {
      throw new Error("poison");
    });
    await listener.listen();
    await jest.advanceTimersByTimeAsync(1_001);
    expect(publish).toHaveBeenCalledTimes(2);
    expect(msg.term).not.toHaveBeenCalled();
    expect(msg.ack).not.toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it("extends the timeout while awaiting a slow handler and stops after settlement", async () => {
    jest.useFakeTimers();
    const msg = makeMessage();
    const { nc, next } = makeFakeNc([msg]);
    const listener = new TaskCreatedListener(nc as never);
    let finish!: () => void;
    listener.onMessage.mockImplementationOnce(async (_data, message) => {
      await new Promise<void>((resolve) => {
        finish = resolve;
      });
      message.ack();
    });
    await listener.listen();
    await jest.advanceTimersByTimeAsync(35_000);
    expect(msg.working).toHaveBeenCalledTimes(3);
    expect(next).toHaveBeenCalledTimes(1);
    finish();
    await jest.advanceTimersByTimeAsync(35_000);
    expect(msg.ack).toHaveBeenCalledTimes(1);
    expect(msg.working).toHaveBeenCalledTimes(3);
    expect(jest.getTimerCount()).toBe(0);
  });

  it("contains pull failures and resumes consuming", async () => {
    jest.useFakeTimers();
    const msg = makeMessage();
    const { nc, next } = makeFakeNc([msg]);
    next.mockRejectedValueOnce(new Error("temporary transport failure"));
    await new TaskCreatedListener(nc as never).listen();
    await jest.advanceTimersByTimeAsync(1_001);
    expect(msg.ack).toHaveBeenCalled();
    expect(jest.getTimerCount()).toBe(0);
  });

  it("does not retry a message already acknowledged by the handler", async () => {
    const msg = makeMessage();
    const { nc } = makeFakeNc([msg]);
    const listener = new TaskCreatedListener(nc as never);
    listener.onMessage.mockImplementationOnce((_data, message) => {
      message.ack();
      throw new Error("late error");
    });
    await listener.listen();
    await flush();
    expect(msg.nak).not.toHaveBeenCalled();
    expect(msg.term).not.toHaveBeenCalled();
  });
});

describe("connectAndSetup", () => {
  it("is exported with the expected shape", () => {
    expect(typeof connectAndSetup).toBe("function");
    expect(EVENTS_STREAM_NAME).toBe("EVENTS");
  });
});
