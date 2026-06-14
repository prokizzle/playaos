import type { PublicChannel } from "./realtime-channels";

export const HEARTBEAT_INTERVAL_MS = 5_000;

export interface SseWriter {
  aborted: boolean;
  writeSSE(event: { event: string; data: string; id?: string }): Promise<void>;
  sleep(ms: number): Promise<unknown>;
}

export async function writeHeartbeatStream(stream: SseWriter): Promise<void> {
  let id = 0;
  while (!stream.aborted) {
    await stream.writeSSE({
      event: "heartbeat",
      data: JSON.stringify({ ts: new Date().toISOString() }),
      id: String(++id),
    });
    await stream.sleep(HEARTBEAT_INTERVAL_MS);
  }
}

export async function writePlaceholderChannelStream(stream: SseWriter, channel: PublicChannel): Promise<void> {
  await stream.writeSSE({
    event: "info",
    data: JSON.stringify({
      message: `Channel "${channel}" is registered but its event source is not yet wired. See ADR-008.`,
    }),
  });

  while (!stream.aborted) {
    await stream.sleep(HEARTBEAT_INTERVAL_MS);
    await stream.writeSSE({ event: "ping", data: "" });
  }
}
