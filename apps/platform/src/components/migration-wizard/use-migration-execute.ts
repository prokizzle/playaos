"use client";

import { useCallback, useRef, useState } from "react";

import type { MappingPlan, TargetTableName } from "@/lib/migration-mapping-types";
import type { ProgressEvent } from "@/lib/migration-runner";

export interface ExecuteRunInput {
  sessionHandle: string;
  plan: MappingPlan;
  /** Re-run just these target tables; omit to run the whole plan. */
  only?: TargetTableName[];
}

export interface UseMigrationExecute {
  run: (input: ExecuteRunInput) => Promise<void>;
  isRunning: boolean;
}

/**
 * Streams the execute route's Server-Sent Events to `onEvent`. Uses fetch + ReadableStream rather
 * than the native `EventSource` so the request can POST the plan body; on a transport failure or a
 * non-2xx response it synthesizes a terminal `run_failed` event so callers always see the run end.
 */
export function useMigrationExecute(executeUrl: string, onEvent: (event: ProgressEvent) => void): UseMigrationExecute {
  const [isRunning, setIsRunning] = useState(false);
  const abortRef = useRef<AbortController | null>(null);

  const run = useCallback(
    async (input: ExecuteRunInput) => {
      // Abort any in-flight run before starting a new one (e.g. a quick re-run).
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setIsRunning(true);
      try {
        const response = await fetch(executeUrl, {
          method: "POST",
          headers: { "content-type": "application/json" },
          body: JSON.stringify(input),
          signal: controller.signal,
        });
        if (!response.ok || !response.body) {
          onEvent({ type: "run_failed", error: await errorMessage(response) });
          return;
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = "";
        for (;;) {
          const { value, done } = await reader.read();
          if (done) break;
          buffer += decoder.decode(value, { stream: true });
          const records = buffer.split("\n\n");
          // The last element is an incomplete record; keep it buffered for the next read.
          buffer = records.pop() ?? "";
          for (const record of records) emitRecord(record, onEvent);
        }
        // Flush any bytes the streaming decoder is still holding (a multibyte char split across the
        // final chunk boundary), then emit a trailing record not terminated by a blank line.
        buffer += decoder.decode();
        if (buffer.trim()) emitRecord(buffer, onEvent);
      } catch {
        // A deliberate abort (unmount / re-run) is not a failure to report.
        if (controller.signal.aborted) return;
        onEvent({
          type: "run_failed",
          error: "Lost the connection to the migration. Check progress and re-run if needed.",
        });
      } finally {
        // Only the most recent run owns the running flag; a superseded run leaves it to its successor.
        if (abortRef.current === controller) {
          abortRef.current = null;
          setIsRunning(false);
        }
      }
    },
    [executeUrl, onEvent],
  );

  return { run, isRunning };
}

/** Parse one SSE record's `data:` line and forward the event; ignore unparseable records. */
function emitRecord(record: string, onEvent: (event: ProgressEvent) => void): void {
  const line = record.split("\n").find((l) => l.startsWith("data:"));
  if (!line) return;
  const data = line.slice("data:".length).trim();
  if (!data) return;
  try {
    onEvent(JSON.parse(data) as ProgressEvent);
  } catch {
    // A malformed record shouldn't kill the rest of the stream.
  }
}

/** Pull the `{ error }` message off a non-2xx JSON response, with a sensible fallback. */
async function errorMessage(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: unknown };
    if (typeof body.error === "string") return body.error;
  } catch {
    // fall through to the generic message
  }
  return "The migration could not be started.";
}
