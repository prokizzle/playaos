import Link from "next/link";
import { notFound } from "next/navigation";
import { Card } from "@playaos/ui";

import { getApplication, getApplicationHistory, type ApplicationEvent } from "@/lib/playaos/application";
import { getSession } from "@/lib/playaos/session";
import { getAnnotations, type ApplicationAnnotations } from "@/lib/playaos/annotation";
import { StatusBadge } from "../_components/StatusBadge";
import { AnnotationScore } from "../_components/AnnotationScore";
import { AnnotationTags } from "../_components/AnnotationTags";
import { AnnotationNotes } from "../_components/AnnotationNotes";
import { ActionBar } from "../_components/ActionBar";
import { AuditTimeline } from "../_components/AuditTimeline";

export default async function ApplicationDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const ctx = await getSession();
  // Fetch application + annotations + history in parallel (annotations +
  // history are best-effort).
  const token = ctx?.session?.accessToken;
  const [app, annotations, events] = await Promise.all([
    getApplication(id),
    token ? getAnnotations(id, token) : (null as ApplicationAnnotations | null),
    token ? getApplicationHistory(id, token) : ([] as ApplicationEvent[]),
  ]);
  if (!app) notFound();

  const fields = app.customFields && Object.keys(app.customFields).length > 0 ? app.customFields : null;

  // Compute annotation-derived display data
  const ann = annotations ?? { notes: [], tags: [], scores: [] };
  const myScore = ann.scores.find((s) => s.adminId === ctx?.claims.profileId)?.value ?? null;
  const otherScores = ann.scores
    .filter((s) => s.adminId !== ctx?.claims.profileId)
    .map((s) => ({ adminId: s.adminId, name: s.adminName ?? "—", value: s.value }));
  const annotationsUnavailable = annotations === null;

  return (
    <div>
      <Link href="/admin/applications" className="mb-4 inline-block text-sm text-court/50 hover:text-court">
        ← Back to applications
      </Link>
      <h1 className="mb-4 font-bold text-2xl">
        {app.member?.firstName ?? app.firstName} {app.member?.lastName ?? app.lastName}
      </h1>

      <ActionBar applicationId={id} currentStatus={app.status} />

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <div className="space-y-4">
          <Section title="Contact">
            <Field label="Email" value={app.member?.email ?? app.email} />
            <Field label="Status" value={<StatusBadge status={app.status} />} />
            <Field label="Submitted" value={app.submittedAt ? new Date(app.submittedAt).toLocaleDateString() : "—"} />
          </Section>

          {app.whyJoin && (
            <Section title="Why Join">
              <p className="whitespace-pre-wrap text-sm text-court/80">{app.whyJoin}</p>
            </Section>
          )}

          {fields && (
            <Section title="Custom Fields">
              {Object.entries(fields)
                .filter(([, value]) => value !== null && value !== "")
                .map(([key, value]) => (
                <Field
                  key={key}
                  label={key.replace(/_/g, " ").replace(/\b\w/g, (c) => c.toUpperCase())}
                  value={Array.isArray(value) ? value.join(", ") : typeof value === "string" ? value : JSON.stringify(value)}
                />
              ))}
            </Section>
          )}
        </div>

        <div className="space-y-4">
          {app.howHeard && <Section title="How They Heard"><p className="text-sm text-court/80">{app.howHeard}</p></Section>}
          {app.shelterType && <Section title="Shelter"><p className="text-sm text-court/80">{app.shelterType}</p></Section>}
        </div>
      </div>

      {/* Activity timeline */}
      <div className="mt-8 border-t border-court/15 pt-6">
        <h2 className="mb-4 font-medium text-xs uppercase tracking-wide text-court/40">
          Activity
        </h2>
        <AuditTimeline events={events} />
      </div>

      {/* Admin judgment panel — internal, additive */}
      <div className="mt-6 border-t border-court/15 pt-6">
        <h2 className="mb-4 font-medium text-xs uppercase tracking-wide text-court/40">
          Internal — admins only
        </h2>
        {annotationsUnavailable ? (
          <p className="text-sm text-court/40">Annotations unavailable — try refreshing.</p>
        ) : (
          <div className="grid gap-6 lg:grid-cols-2">
            <div className="space-y-4">
              <Section title="Fit Score">
                <AnnotationScore applicationId={id} myScore={myScore} otherScores={otherScores} />
              </Section>
              <Section title="Tags">
                <AnnotationTags applicationId={id} active={ann.tags} />
              </Section>
            </div>
            <Section title="Notes">
              <AnnotationNotes applicationId={id} notes={ann.notes} />
            </Section>
          </div>
        )}
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <Card
      title={title}
      className="rounded border border-court/15 bg-white"
      headerClassName="px-4 pt-4"
      titleClassName="mb-3 font-medium text-sm text-court/50"
      bodyClassName="px-4 pb-4"
    >
      {children}
    </Card>
  );
}

function Field({ label, value }: { label: string; value: React.ReactNode }) {
  if (value === null || value === undefined || value === "") return null;
  return (
    <div className="flex justify-between gap-4 border-b border-court/10 py-2 text-sm last:border-0">
      <span className="text-court/50">{label}</span>
      <span className="font-medium text-court">{value}</span>
    </div>
  );
}
