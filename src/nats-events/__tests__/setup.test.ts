import { type Mock, vi } from "vitest";
import { connect } from "nats";
import {
  connectAndSetup,
  DEAD_LETTER_STREAM_NAME,
  EVENTS_STREAM_NAME,
} from "../setup";

vi.mock("nats", async () => ({
  ...(await vi.importActual<typeof import("nats")>("nats")),
  connect: vi.fn(),
}));

function connection(existing = true) {
  const info = vi.fn().mockImplementation(async () => {
    if (!existing) throw Object.assign(new Error("missing"), { code: "404" });
    return {};
  });
  const add = vi.fn().mockResolvedValue({});
  const update = vi.fn().mockResolvedValue({});
  const close = vi.fn().mockResolvedValue(undefined);
  const nc = {
    jetstreamManager: async () => ({ streams: { info, add, update } }),
    jetstream: vi.fn(),
    close,
  };
  (connect as Mock).mockResolvedValue(nc);
  return { info, add, update, close };
}

beforeEach(() => {
  vi.clearAllMocks();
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
