"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { AdminApplicationQueue, AdminApplicationActions } from "@playaos/ui-kit/admin";
import type { ApplicationAdmin } from "@playaos/api-client";
import type { ApplicationFilters } from "@/lib/playaos/applications";
import { loadApplicationQueue, runApplicationWorkflow } from "./actions";

export function ApplicationTable({
  applications,
  filters = {},
}: {
  applications: ApplicationAdmin[];
  filters?: ApplicationFilters;
}) {
  const filterKey = JSON.stringify(filters);
  const [canonical, setCanonical] = useState({ source: applications, filterKey, rows: applications });
  const rows = canonical.source === applications && canonical.filterKey === filterKey ? canonical.rows : applications;
  const generation = useRef(0);
  const latestRead = useRef(0);
  const region = useRef<HTMLElement>(null);
  const focusAfterCommit = useRef(false);
  const snapshot = filterKey;
  const currentSnapshot = useRef(snapshot);
  useLayoutEffect(() => {
    currentSnapshot.current = snapshot;
  }, [snapshot]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Filter ownership invalidates stale reads even when rows are reused.
  useEffect(() => {
    generation.current++;
  }, [applications, snapshot]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: Recover after row removal releases an open modal's inert region.
  useEffect(() => {
    if (focusAfterCommit.current) {
      focusAfterCommit.current = false;
      region.current?.focus();
    }
  }, [rows]);
  async function mutation(id: string, input: Parameters<typeof runApplicationWorkflow>[1]) {
    const result = await runApplicationWorkflow(id, input);
    return result.ok ? { ok: true as const } : result;
  }
  return (
    <section ref={region} tabIndex={-1} aria-label="Application queue">
      <AdminApplicationQueue
        applications={rows}
        getApplicationHref={(id) => `/admin/applications/${encodeURIComponent(id)}`}
        renderActions={(application) => (
          <AdminApplicationActions
            key={application.id}
            application={application}
            detailsHref={`/admin/applications/${encodeURIComponent(application.id)}`}
            visibleTransitions={["approved", "rejected", "waitlisted", "interviewed"]}
            actions={{
              invite: (id) => mutation(id, { action: "invite" }),
              transition: (id, to, reason) => mutation(id, { action: "transition", to, ...(reason ? { reason } : {}) }),
              addInterviewNote: (id, note) => mutation(id, { action: "interview_note", note }),
              reload: async () => {
                if (snapshot !== currentSnapshot.current)
                  throw new Error("Filters changed. Retry refresh before another action.");
                const owner = generation.current;
                const read = ++latestRead.current;
                const result = await loadApplicationQueue(filters);
                if (!result.ok) throw new Error(result.error);
                if (owner !== generation.current || read !== latestRead.current || snapshot !== currentSnapshot.current)
                  throw new Error("The queue changed during refresh. Retry refresh before another action.");
                const focused =
                  document.activeElement instanceof HTMLElement
                    ? document.activeElement
                        .closest("[data-admin-application-id]")
                        ?.getAttribute("data-admin-application-id")
                    : null;
                if (focused && !result.value.some((row) => row.id === focused)) {
                  focusAfterCommit.current = true;
                  region.current?.focus();
                }
                setCanonical({ source: applications, filterKey, rows: result.value });
              },
            }}
          />
        )}
      />
    </section>
  );
}
