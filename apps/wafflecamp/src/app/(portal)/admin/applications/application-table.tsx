"use client";

import { useEffect, useLayoutEffect, useRef, useState } from "react";

import { useRouter } from "next/navigation";

import type { AdminApplicationQueueRow } from "@playaos/ui-kit/admin";
import { AdminApplicationActions, AdminApplicationQueue } from "@playaos/ui-kit/admin";
import { formatDistanceToNow } from "date-fns";

import type { Result } from "@/lib/errors/result";
import type { AdminApplicationRow, ApplicationListFilters } from "@/lib/playaos/domains/applications";

import { applicationStatusColors } from "./application-badges";
import { loadApplicationQueue } from "./application-queue-actions";

export interface ApplicationTableActions {
  sendInterviewInvite: (id: string) => Promise<Result<void>>;
  approveApplication: (id: string) => Promise<Result<void>>;
  rejectApplication: (id: string, reason: string) => Promise<Result<void>>;
  addInterviewNote: (id: string, note: string) => Promise<Result<void>>;
}
function publicRow(app: AdminApplicationRow): AdminApplicationQueueRow {
  return {
    id: app.id,
    status: app.status,
    firstName: app.profile?.name,
    lastName: null,
    email: app.profile?.email,
    createdAt: app.created_at,
    burningManBefore: app.burning_man_before,
    referrer: app.referred_by,
    workflowCapabilities: app.workflowCapabilities,
  };
}
function actionResult(result: Result<void>) {
  return result.success ? { ok: true as const } : { ok: false as const, error: result.error };
}
export function ApplicationTable({
  applications,
  actions,
  filters = {},
}: {
  applications: AdminApplicationRow[];
  actions: ApplicationTableActions;
  filters?: ApplicationListFilters;
}) {
  const router = useRouter();
  const [rows, setRows] = useState(applications);
  const generation = useRef(0);
  const latestRead = useRef(0);
  const container = useRef<HTMLElement>(null);
  const pendingFocus = useRef(false);
  const snapshotKey = JSON.stringify(filters);
  const latestSnapshot = useRef(snapshotKey);
  useLayoutEffect(() => {
    latestSnapshot.current = snapshotKey;
  }, [snapshotKey]);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Filter changes invalidate pending reads even with the same host rows.
  useEffect(() => {
    generation.current++;
    setRows(applications);
  }, [applications, snapshotKey]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: Restore focus after the canonical rows commit removes an inert modal.
  useEffect(() => {
    if (pendingFocus.current) {
      pendingFocus.current = false;
      container.current?.focus();
    }
  }, [rows]);
  return (
    <section ref={container} tabIndex={-1} aria-label="Applications">
      <AdminApplicationQueue
        applications={rows.map(publicRow)}
        getApplicationHref={(id) => `/admin/applications/${encodeURIComponent(id)}`}
        formatAppliedAt={(value) => formatDistanceToNow(new Date(value), { addSuffix: true })}
        statusClassNames={applicationStatusColors}
        renderActions={(app) => (
          <AdminApplicationActions
            key={app.id}
            application={app}
            detailsHref={`/admin/applications/${encodeURIComponent(app.id)}`}
            visibleTransitions={["approved", "rejected"]}
            actions={{
              invite: async (id) => actionResult(await actions.sendInterviewInvite(id)),
              transition: async (id, to, reason) => {
                if (to === "approved") return actionResult(await actions.approveApplication(id));
                if (to === "rejected") return actionResult(await actions.rejectApplication(id, reason ?? ""));
                return { ok: false, error: "This transition is not supported here." };
              },
              addInterviewNote: async (id, note) => actionResult(await actions.addInterviewNote(id, note)),
              reload: async () => {
                if (snapshotKey !== latestSnapshot.current) {
                  throw new Error("Application filters changed. Retry refresh before another action.");
                }
                const request = generation.current;
                const read = ++latestRead.current;
                const result = await loadApplicationQueue(filters);
                if (!result.success) throw new Error(result.error);
                if (
                  snapshotKey !== latestSnapshot.current ||
                  request !== generation.current ||
                  read !== latestRead.current
                ) {
                  throw new Error("The application list changed during refresh. Retry refresh before another action.");
                }
                const next = result.data.filter((row) => row.profile !== null);
                const focused = globalThis.document.activeElement;
                const focusedId =
                  focused instanceof HTMLElement
                    ? focused.closest("[data-admin-application-id]")?.getAttribute("data-admin-application-id")
                    : null;
                if (focusedId && !next.some((row) => row.id === focusedId)) {
                  pendingFocus.current = true;
                  container.current?.focus();
                }
                setRows(next);
                router.refresh();
              },
            }}
          />
        )}
      />
    </section>
  );
}
