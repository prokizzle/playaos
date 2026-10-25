"use client";
import { useEffect, useRef, useState } from "react";
import { useAdminRecordAction } from "@playaos/ui";
import { AdminActivityFeed } from "@playaos/ui-kit";
import { AdminApplicationActions, AnnotationPanel } from "@playaos/ui-kit/admin";
import { BRC_TRIAGE_TAGS } from "@/lib/playaos/annotation-tags";
import { loadApplicationRecord, runApplicationWorkflow } from "../actions";
import { saveApplicationAnnotation } from "../annotation-actions";

type Snapshot = Extract<Awaited<ReturnType<typeof loadApplicationRecord>>, { ok: true }>["value"];
export function ApplicationRecord({
  initial,
  ownerKey,
  profileId,
}: {
  initial: Snapshot;
  ownerKey: string;
  profileId: string;
}) {
  return (
    <ApplicationRecordBody key={`${ownerKey}:${initial.application.id}`} initial={initial} profileId={profileId} />
  );
}
function ApplicationRecordBody({ initial, profileId }: { initial: Snapshot; profileId: string }) {
  const [canonical, setCanonical] = useState({ source: initial, snapshot: initial });
  const snapshot = canonical.source === initial ? canonical.snapshot : initial;
  const generation = useRef(0);
  const region = useRef<HTMLElement>(null);
  const restoreFocus = useRef(false);
  // biome-ignore lint/correctness/useExhaustiveDependencies: Each new host snapshot invalidates outstanding reads without remounting the record controller.
  useEffect(() => {
    generation.current++;
  }, [initial]);
  useEffect(
    () => () => {
      generation.current++;
    },
    [],
  );
  // biome-ignore lint/correctness/useExhaustiveDependencies: Focus after a canonical commit releases a removed dialog's inert region.
  useEffect(() => {
    if (restoreFocus.current) {
      restoreFocus.current = false;
      region.current?.focus();
    }
  }, [snapshot]);
  const app = snapshot.application;
  async function reloadRecord() {
    const owner = generation.current;
    const response = await loadApplicationRecord(app.id);
    if (!response.ok) throw new Error(response.error);
    if (owner !== generation.current) throw new Error("Application changed during refresh. Retry refresh.");
    if (document.activeElement instanceof HTMLElement && document.activeElement.closest("dialog")) {
      restoreFocus.current = true;
      region.current?.focus();
    }
    setCanonical({ source: initial, snapshot: response.value });
  }
  const controller = useAdminRecordAction({ ownerKey: app.id, reload: reloadRecord });
  async function workflow(id: string, input: Parameters<typeof runApplicationWorkflow>[1]) {
    const response = await runApplicationWorkflow(id, input);
    return response.ok ? { ok: true as const } : response;
  }
  async function annotate(kind: "notes" | "tags" | "scores", value: unknown) {
    return controller.execute(() => saveApplicationAnnotation(app.id, kind, value));
  }
  const permissions = app.workflowCapabilities?.annotations;
  const tabs = [
    permissions?.notes ? ("notes" as const) : null,
    permissions?.tags ? ("tags" as const) : null,
    permissions?.scores ? ("score" as const) : null,
  ].filter((tab): tab is "notes" | "tags" | "score" => tab !== null);
  const fields = app.customFields
    ? Object.entries(app.customFields).filter(([, value]) => value !== null && value !== "")
    : [];
  return (
    <section ref={region} tabIndex={-1} aria-label="Application detail" className="space-y-6">
      <h1 className="font-bold text-2xl">
        {[app.firstName, app.lastName].filter(Boolean).join(" ") || app.email || "Applicant"}
      </h1>
      <AdminApplicationActions
        application={app}
        controller={controller}
        visibleTransitions={["approved", "rejected", "waitlisted", "interviewed"]}
        actions={{
          invite: (id) => workflow(id, { action: "invite" }),
          transition: (id, to, reason) => workflow(id, { action: "transition", to, ...(reason ? { reason } : {}) }),
          addInterviewNote: (id, note) => workflow(id, { action: "interview_note", note }),
          reload: reloadRecord,
        }}
      />
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="card bg-base-100 border border-base-300">
          <div className="card-body">
            <h2 className="card-title">Applicant details</h2>
            <dl className="space-y-2">
              <dt>Email</dt>
              <dd>{app.email ?? "—"}</dd>
              <dt>Status</dt>
              <dd>{app.status?.replaceAll("_", " ") ?? "—"}</dd>
              {app.phone && (
                <>
                  <dt>Phone</dt>
                  <dd>{app.phone}</dd>
                </>
              )}
              {app.whyJoin && (
                <>
                  <dt>Why join</dt>
                  <dd className="whitespace-pre-wrap">{app.whyJoin}</dd>
                </>
              )}
              {app.howHeard && (
                <>
                  <dt>How they heard</dt>
                  <dd>{app.howHeard}</dd>
                </>
              )}
              {app.shelterType && (
                <>
                  <dt>Shelter</dt>
                  <dd>{app.shelterType}</dd>
                </>
              )}
            </dl>
            {fields.length > 0 && (
              <dl className="space-y-2">
                {fields.map(([key, value]) => (
                  <div key={key}>
                    <dt className="font-medium">{key.replaceAll("_", " ")}</dt>
                    <dd>{typeof value === "string" ? value : JSON.stringify(value)}</dd>
                  </div>
                ))}
              </dl>
            )}
          </div>
        </section>
        <section className="card bg-base-100 border border-base-300">
          <div className="card-body">
            <h2 className="card-title">Internal annotations</h2>
            <p className="text-sm">
              Your fit score:{" "}
              {snapshot.annotations.scores.find((score) => score.adminId === profileId)?.value ?? "Not scored"}
            </p>
            <ul>
              {snapshot.annotations.scores
                .filter((score) => score.adminId !== profileId)
                .map((score) => (
                  <li key={score.adminId}>
                    {score.adminName ?? "Administrator"}: {score.value}
                  </li>
                ))}
            </ul>
            <p>Tags: {snapshot.annotations.tags.join(", ") || "None"}</p>
            <ul>
              {snapshot.annotations.notes.map((note) => (
                <li key={note.id}>
                  <p className="whitespace-pre-wrap">{note.body}</p>
                  <small>
                    {note.authorName ?? "Administrator"} · {note.createdAt}
                  </small>
                </li>
              ))}
            </ul>
            {tabs.length ? (
              <AnnotationPanel
                applicationId={app.id}
                enabledTabs={tabs}
                disabled={controller.busy || controller.needsReload}
                noteFields={[{ name: "body", label: "Internal note", type: "textarea", required: true }]}
                tagFields={[
                  {
                    name: "tags",
                    label: `Replace all tags (comma-separated: ${BRC_TRIAGE_TAGS.join(", ")})`,
                    type: "text",
                  },
                ]}
                scoreFields={[{ name: "value", label: "Fit score (1–5)", type: "number", required: true }]}
                onAddNote={(payload) => annotate("notes", String(payload.get("body") ?? ""))}
                onSetTags={(payload) =>
                  annotate(
                    "tags",
                    String(payload.get("tags") ?? "")
                      .split(",")
                      .map((value) => value.trim())
                      .filter(Boolean),
                  )
                }
                onSetScore={(payload) => annotate("scores", Number(payload.get("value")))}
              />
            ) : (
              <p>Annotation changes are unavailable for your current permissions.</p>
            )}
          </div>
        </section>
      </div>
      <AdminActivityFeed
        entries={snapshot.activity.map((entry) => ({
          id: entry.id,
          label:
            entry.action?.replaceAll("_", " ") ?? (entry.direction === "inbound" ? "Message received" : "Message sent"),
          timestamp: entry.timestamp,
          actor: entry.actorName ?? entry.fromEmail,
          subject: entry.subject,
          body: entry.body,
          details: entry.details ? (
            <pre className="whitespace-pre-wrap break-words text-xs">{JSON.stringify(entry.details, null, 2)}</pre>
          ) : undefined,
        }))}
      />
    </section>
  );
}
