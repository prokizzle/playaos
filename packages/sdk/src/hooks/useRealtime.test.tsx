import type { ReactNode } from "react";

import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayaOSProvider } from "../PlayaOSProvider";
import { useRealtime } from "./useRealtime";

vi.mock("@playaos/api-client", () => ({
  createClient: (opts: { baseUrl: string; apiKey: string }) => ({
    baseUrl: opts.baseUrl,
    apiKey: opts.apiKey,
    dues: { list: vi.fn() },
    payments: { page: vi.fn() },
  }),
  ApiClientError: class ApiClientError extends Error {},
}));

const BASE_URL = "https://demo-camp.playaos.app";

function withProvider(children: ReactNode) {
  return (
    <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp" baseUrl={BASE_URL}>
      {children}
    </PlayaOSProvider>
  );
}

// Build a ReadableStream that emits a single SSE record then stays open.
function makeSseStream(records: string[]): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let i = 0;
  return new ReadableStream({
    async pull(controller) {
      if (i < records.length) {
        controller.enqueue(encoder.encode(records[i] as string));
        i++;
      } else {
        // Close the stream so the hook's read loop exits cleanly.
        controller.close();
      }
    },
  });
}

let fetchSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  fetchSpy = vi.spyOn(globalThis, "fetch") as ReturnType<typeof vi.spyOn>;
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("useRealtime", () => {
  it("connects to the realtime endpoint with a Bearer auth header", async () => {
    fetchSpy.mockResolvedValue(
      new Response(makeSseStream([`event: heartbeat\ndata: {"ts":"2026-05-06T00:00:00Z"}\n\n`]), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }) as unknown as Response,
    );

    const { result } = renderHook(() => useRealtime("heartbeat"), {
      wrapper: ({ children }) => withProvider(children),
    });

    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const [url, init] = fetchSpy.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(`${BASE_URL}/api/v1/realtime/heartbeat`);
    const headers = init.headers as Record<string, string>;
    expect(headers.Authorization).toBe("Bearer pk_test_abc");
    expect(headers.Accept).toBe("text/event-stream");

    await waitFor(() => expect(result.current.status).toBe("open"));
    await waitFor(() => expect(result.current.data).toEqual({ ts: "2026-05-06T00:00:00Z" }));
  });

  it("parses multiple events from a single response chunk", async () => {
    fetchSpy.mockResolvedValue(
      new Response(
        makeSseStream([`event: tick\ndata: {"n":1}\n\nevent: tick\ndata: {"n":2}\n\nevent: tick\ndata: {"n":3}\n\n`]),
        { status: 200, headers: { "content-type": "text/event-stream" } },
      ) as unknown as Response,
    );

    const { result } = renderHook(() => useRealtime<{ n: number }>("heartbeat"), {
      wrapper: ({ children }) => withProvider(children),
    });

    // Last event wins — `data` reflects the most recent payload.
    await waitFor(() => expect(result.current.data).toEqual({ n: 3 }));
  });

  it("re-subscribes when the channel argument changes", async () => {
    fetchSpy.mockImplementation(async (url: string | URL | Request) => {
      const u = typeof url === "string" ? url : (url as URL).toString();
      const channel = u.split("/").pop();
      return new Response(makeSseStream([`event: x\ndata: {"channel":"${channel}"}\n\n`]), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }) as unknown as Response;
    });

    const { result, rerender } = renderHook(
      ({ channel }: { channel: string }) => useRealtime<{ channel: string }>(channel),
      {
        initialProps: { channel: "heartbeat" },
        wrapper: ({ children }) => withProvider(children),
      },
    );

    await waitFor(() => expect(result.current.data).toEqual({ channel: "heartbeat" }));

    rerender({ channel: "dues.updates" });

    await waitFor(() => expect(result.current.data).toEqual({ channel: "dues.updates" }));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("clears stale data when channel changes (no leak from previous subscription)", async () => {
    let i = 0;
    let secondResolve!: (r: Response) => void;
    fetchSpy.mockImplementation((): Promise<Response> => {
      i++;
      if (i === 1) {
        return Promise.resolve(
          new Response(makeSseStream([`event: x\ndata: {"channel":"first"}\n\n`]), {
            status: 200,
            headers: { "content-type": "text/event-stream" },
          }) as unknown as Response,
        );
      }
      // Hold the second connection open so we can observe the cleared
      // intermediate state before any new payload arrives.
      return new Promise<Response>((r) => {
        secondResolve = r;
      });
    });

    const { result, rerender } = renderHook(
      ({ channel }: { channel: string }) => useRealtime<{ channel: string }>(channel),
      {
        initialProps: { channel: "heartbeat" },
        wrapper: ({ children }) => withProvider(children),
      },
    );

    await waitFor(() => expect(result.current.data).toEqual({ channel: "first" }));

    rerender({ channel: "dues.updates" });

    // Previous channel's payload must NOT bleed through during the new connect.
    await waitFor(() => expect(result.current.data).toBeNull());
    expect(result.current.status).toBe("connecting");

    // Resolve the second connection so the test cleans up cleanly.
    secondResolve(
      new Response(makeSseStream([`event: x\ndata: {"channel":"second"}\n\n`]), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }) as unknown as Response,
    );
  });

  it("clears data and goes idle when channel becomes empty", async () => {
    fetchSpy.mockResolvedValue(
      new Response(makeSseStream([`event: x\ndata: {"v":1}\n\n`]), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }) as unknown as Response,
    );

    const { result, rerender } = renderHook(({ channel }: { channel: string }) => useRealtime<{ v: number }>(channel), {
      initialProps: { channel: "heartbeat" },
      wrapper: ({ children }) => withProvider(children),
    });

    await waitFor(() => expect(result.current.data).toEqual({ v: 1 }));

    rerender({ channel: "" });

    await waitFor(() => expect(result.current.status).toBe("idle"));
    expect(result.current.data).toBeNull();
    expect(result.current.error).toBeNull();
  });

  it("filters keepalives — empty data: records do not surface as data", async () => {
    fetchSpy.mockResolvedValue(
      new Response(makeSseStream([`event: info\ndata: {"hello":"world"}\n\nevent: ping\ndata: \n\n`]), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }) as unknown as Response,
    );

    const { result } = renderHook(() => useRealtime<{ hello: string }>("dues.updates"), {
      wrapper: ({ children }) => withProvider(children),
    });

    await waitFor(() => expect(result.current.data).toEqual({ hello: "world" }));
    // Wait long enough that any second-record processing would have settled.
    await new Promise((r) => setTimeout(r, 30));
    expect(result.current.data).toEqual({ hello: "world" });
  });

  it("does not reconnect on 401 — surfaces error and stops", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 401 }) as unknown as Response);

    const { result } = renderHook(() => useRealtime("heartbeat"), {
      wrapper: ({ children }) => withProvider(children),
    });

    await waitFor(() => expect(result.current.status).toBe("error"));
    expect(result.current.error).not.toBeNull();
    expect(result.current.error?.message).toMatch(/denied/i);
    // Wait for any reconnect timer to potentially fire — fetch should
    // still have been called only once.
    await new Promise((r) => setTimeout(r, 50));
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("does not reconnect on 403 — surfaces error and stops", async () => {
    fetchSpy.mockResolvedValue(new Response(null, { status: 403 }) as unknown as Response);

    const { result } = renderHook(() => useRealtime("heartbeat"), {
      wrapper: ({ children }) => withProvider(children),
    });

    await waitFor(() => expect(result.current.status).toBe("error"));
    await new Promise((r) => setTimeout(r, 50));
    expect(fetchSpy).toHaveBeenCalledOnce();
  });

  it("aborts the fetch on unmount", async () => {
    let abortSignal: AbortSignal | undefined;
    fetchSpy.mockImplementation(async (_url: unknown, init?: RequestInit) => {
      abortSignal = init?.signal as AbortSignal;
      return new Response(makeSseStream([`event: x\ndata: {"ok":true}\n\n`]), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }) as unknown as Response;
    });

    const { result, unmount } = renderHook(() => useRealtime("heartbeat"), {
      wrapper: ({ children }) => withProvider(children),
    });

    await waitFor(() => expect(result.current.status).toBe("open"));
    unmount();
    expect(abortSignal?.aborted).toBe(true);
  });

  it("ignores malformed JSON in a data record (control records pass through)", async () => {
    fetchSpy.mockResolvedValue(
      new Response(makeSseStream([`event: x\ndata: not-json\n\nevent: x\ndata: {"valid":true}\n\n`]), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }) as unknown as Response,
    );

    const { result } = renderHook(() => useRealtime<{ valid: boolean }>("heartbeat"), {
      wrapper: ({ children }) => withProvider(children),
    });

    // Bad payload skipped; valid payload surfaces as `data`.
    await waitFor(() => expect(result.current.data).toEqual({ valid: true }));
  });

  it("starts in idle status when channel is empty", async () => {
    const { result } = renderHook(() => useRealtime(""), { wrapper: ({ children }) => withProvider(children) });
    // Effect runs but bails out of fetching for empty channel.
    await act(async () => {
      // let effect flush
      await Promise.resolve();
    });
    expect(result.current.status).toBe("idle");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("reconnects on network error after backoff", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchSpy.mockRejectedValueOnce(new Error("network down")).mockResolvedValue(
      new Response(makeSseStream([`event: x\ndata: {"after":"reconnect"}\n\n`]), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }) as unknown as Response,
    );

    const { result } = renderHook(() => useRealtime<{ after: string }>("heartbeat"), {
      wrapper: ({ children }) => withProvider(children),
    });

    // First connect fails → status: error
    await waitFor(() => expect(result.current.status).toBe("error"));

    // Advance past the 1s initial backoff so the reconnect fires.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    await waitFor(() => expect(result.current.data).toEqual({ after: "reconnect" }));
    expect(fetchSpy).toHaveBeenCalledTimes(2);
  });

  it("clears error state once a reconnect succeeds", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    fetchSpy.mockRejectedValueOnce(new Error("network down")).mockResolvedValue(
      new Response(makeSseStream([`event: x\ndata: {"ok":true}\n\n`]), {
        status: 200,
        headers: { "content-type": "text/event-stream" },
      }) as unknown as Response,
    );

    const { result } = renderHook(() => useRealtime("heartbeat"), {
      wrapper: ({ children }) => withProvider(children),
    });

    // First connect fails → error populated.
    await waitFor(() => expect(result.current.error).not.toBeNull());

    // Advance past the backoff so the reconnect fires.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1100);
    });

    // Successful reconnect must clear the error so consumers don't see
    // status: "open" with a stale error.
    await waitFor(() => expect(result.current.status).toBe("open"));
    expect(result.current.error).toBeNull();
  });

  it("throws when used outside <PlayaOSProvider>", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => renderHook(() => useRealtime("heartbeat"))).toThrow(/PlayaOSProvider/);
    spy.mockRestore();
  });
});
