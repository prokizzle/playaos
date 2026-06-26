import { act, renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { MappingPlan } from "@/lib/migration-mapping-types";
import type { ProgressEvent } from "@/lib/migration-runner";

import { useMigrationExecute } from "./use-migration-execute";

const PLAN = { version: 1, sourceProfile: "wafw", unmappedSourcePolicy: "warn", tables: [] } as MappingPlan;
const INPUT = { sessionHandle: "h", plan: PLAN };

const sse = (event: ProgressEvent): string => `data: ${JSON.stringify(event)}\n\n`;

/** A streamed Response that emits the given byte chunks then closes. */
function streamResponse(chunks: string[], { ok = true, status = 200 } = {}): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return { ok, status, body } as unknown as Response;
}

function jsonResponse(payload: unknown, status: number): Response {
  return { ok: false, status, body: null, json: async () => payload } as unknown as Response;
}

/** A streamed Response that emits raw byte chunks (to split a multibyte char across reads) then closes. */
function byteStreamResponse(chunks: Uint8Array[]): Response {
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(chunk);
      controller.close();
    },
  });
  return { ok: true, status: 200, body } as unknown as Response;
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("useMigrationExecute", () => {
  it("parses each SSE record and forwards the events in order", async () => {
    const events: ProgressEvent[] = [
      { type: "run_started", tables: [{ targetTable: "profiles", sourceTable: "members" }] },
      {
        type: "table_done",
        result: { targetTable: "profiles", sourceTable: "members", read: 2, inserted: 2, skipped: 0, status: "done" },
      },
      { type: "run_done", result: { tables: [] } },
    ];
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamResponse(events.map(sse))));

    const onEvent = vi.fn();
    const { result } = renderHook(() => useMigrationExecute("/exec", onEvent));
    await act(async () => {
      await result.current.run(INPUT);
    });

    expect(onEvent.mock.calls.map((c) => c[0].type)).toEqual(["run_started", "table_done", "run_done"]);
  });

  it("reassembles an event split across two read chunks", async () => {
    const event: ProgressEvent = { type: "run_done", result: { tables: [] } };
    const wire = sse(event);
    const mid = Math.floor(wire.length / 2);
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(streamResponse([wire.slice(0, mid), wire.slice(mid)])));

    const onEvent = vi.fn();
    const { result } = renderHook(() => useMigrationExecute("/exec", onEvent));
    await act(async () => {
      await result.current.run(INPUT);
    });

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith(event);
  });

  it("reassembles a multibyte character split across read chunks", async () => {
    // "café" — the é is two UTF-8 bytes (0xC3 0xA9); split the stream between them.
    const event: ProgressEvent = { type: "run_failed", error: "café build failed" };
    const bytes = new TextEncoder().encode(sse(event));
    const cut = bytes.indexOf(0xc3) + 1; // between the two bytes of é
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(byteStreamResponse([bytes.slice(0, cut), bytes.slice(cut)])));

    const onEvent = vi.fn();
    const { result } = renderHook(() => useMigrationExecute("/exec", onEvent));
    await act(async () => {
      await result.current.run(INPUT);
    });

    expect(onEvent).toHaveBeenCalledTimes(1);
    expect(onEvent).toHaveBeenCalledWith(event);
  });

  it("synthesizes a run_failed event from a non-2xx response", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(jsonResponse({ error: "expired session" }, 401)));

    const onEvent = vi.fn();
    const { result } = renderHook(() => useMigrationExecute("/exec", onEvent));
    await act(async () => {
      await result.current.run(INPUT);
    });

    expect(onEvent).toHaveBeenCalledWith({ type: "run_failed", error: "expired session" });
  });

  it("synthesizes a run_failed event when the request throws", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new Error("network down")));

    const onEvent = vi.fn();
    const { result } = renderHook(() => useMigrationExecute("/exec", onEvent));
    await act(async () => {
      await result.current.run(INPUT);
    });

    expect(onEvent).toHaveBeenCalledWith(expect.objectContaining({ type: "run_failed" }));
  });
});
