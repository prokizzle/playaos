import { describe, expect, it, vi } from "vitest";

import { HEARTBEAT_INTERVAL_MS, writeHeartbeatStream, writePlaceholderChannelStream } from "./realtime-streams";

function createOneShotStream() {
  return {
    aborted: false,
    writeSSE: vi.fn(async () => undefined),
    sleep: vi.fn(async function sleep(this: { aborted: boolean }) {
      this.aborted = true;
    }),
  };
}

describe("realtime stream helpers", () => {
  it("writes heartbeat events with incrementing ids", async () => {
    const stream = createOneShotStream();

    await writeHeartbeatStream(stream);

    expect(stream.writeSSE).toHaveBeenCalledWith(expect.objectContaining({ event: "heartbeat", id: "1" }));
    expect(stream.sleep).toHaveBeenCalledWith(HEARTBEAT_INTERVAL_MS);
  });

  it("writes placeholder info before keepalive pings", async () => {
    const stream = createOneShotStream();

    await writePlaceholderChannelStream(stream, "dues.updates");

    expect(stream.writeSSE).toHaveBeenNthCalledWith(1, {
      event: "info",
      data: JSON.stringify({
        message: 'Channel "dues.updates" is registered but its event source is not yet wired. See ADR-008.',
      }),
    });
    expect(stream.writeSSE).toHaveBeenNthCalledWith(2, { event: "ping", data: "" });
  });
});
