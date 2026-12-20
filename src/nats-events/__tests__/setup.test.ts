import { connect } from "nats";
import {
  connectAndSetup,
  DEAD_LETTER_STREAM_NAME,
  EVENTS_STREAM_NAME,
} from "../setup";

jest.mock("nats", () => ({
  ...jest.requireActual("nats"),
  connect: jest.fn(),
}));

function connection(existing = true) {
  const info = jest.fn().mockImplementation(async () => {
    if (!existing) throw Object.assign(new Error("missing"), { code: "404" });
    return {};
  });
  const add = jest.fn().mockResolvedValue({});
  const update = jest.fn().mockResolvedValue({});
  const close = jest.fn().mockResolvedValue(undefined);
  const nc = {
    jetstreamManager: async () => ({ streams: { info, add, update } }),
    jetstream: jest.fn(),
    close,
  };
  (connect as jest.Mock).mockResolvedValue(nc);
  return { info, add, update, close };
}

beforeEach(() => {
  jest.clearAllMocks();
});

it("creates separate event and persistent dead-letter streams", async () => {
  const { add } = connection(false);
  await connectAndSetup({ servers: "localhost", name: "test" });
  expect(add).toHaveBeenCalledWith(
    expect.objectContaining({ name: EVENTS_STREAM_NAME, subjects: ["*"] }),
  );
  expect(add).toHaveBeenCalledWith(
    expect.objectContaining({
      name: DEAD_LETTER_STREAM_NAME,
      subjects: ["dead-letter.>"],
      storage: "file",
      max_bytes: 256 * 1024 * 1024,
      max_age: 30 * 24 * 60 * 60 * 1_000_000_000,
    }),
  );
});

it("preserves existing dead-letter stream configuration", async () => {
  const { add, update } = connection();
  await connectAndSetup({ servers: "localhost", name: "test" });
  expect(add).not.toHaveBeenCalled();
  expect(update).toHaveBeenCalledTimes(1);
  expect(update).toHaveBeenCalledWith(EVENTS_STREAM_NAME, expect.any(Object));
});

it("closes a connection on provisioning failure without creating replacement streams", async () => {
  const { info, add, close } = connection();
  info.mockRejectedValueOnce(new Error("permission denied"));
  await expect(
    connectAndSetup({ servers: "localhost", name: "test" }),
  ).rejects.toThrow("permission denied");
  expect(add).not.toHaveBeenCalled();
  expect(close).toHaveBeenCalledTimes(1);
});
