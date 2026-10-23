// app/admin/members/[id]/page.tsx
import Link from "next/link";
import { notFound } from "next/navigation";

import { playaos } from "@/lib/playaos/client";
import { listMembers } from "@/lib/playaos/members";
import { sheetdbRowsByEmail } from "@/lib/sheetdb/read";
import type { DuesStatus, Member } from "@playaos/api-client";
import { listAll } from "@/lib/playaos/pagination";

export const dynamic = "force-dynamic";

export default async function MemberDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const member = await playaos.members.get(id).catch(() => null as Member | null);
  if (!member) notFound();

  const displayName =
    member.name ?? [member.firstName, member.lastName].filter(Boolean).join(" ").trim();

  // Dues (best-effort)
  let dues: DuesStatus[] = [];
  try {
    dues = await listAll((cursor) => playaos.dues.list({ userId: id, year: new Date().getFullYear(), cursor }));
  } catch { /* best-effort */ }

  const owed = dues.reduce((sum, d) => {
    const bal = Number(d.balance ?? d.amountOwed ?? 0);
    return sum + (Number.isFinite(bal) && bal > 0 ? bal : 0);
  }, 0);

  // Camp fields from SheetDB (best-effort)
  const sheet = member.email
    ? await sheetdbRowsByEmail().catch(() => new Map()).then((m) => m.get(member.email!.toLowerCase()))
    : null;

  return (
    <div>
      <Link href="/admin/members" className="mb-4 inline-block text-sm text-court/50 hover:text-court">
        ← Back to members
      </Link>
      <h1 className="mb-6 font-bold text-2xl">
        {displayName || "—"}
      </h1>

      <div className="grid gap-6 lg:grid-cols-2">
        {/* Profile */}
        <div className="space-y-4">
          <Section title="Profile">
            <Field label="Name" value={displayName || null} />
            <Field label="Email" value={member.email ?? null} />
            {member.role && <Field label="Role" value={member.role} />}
            {member.status && <Field label="Status" value={member.status} />}
            {member.playaName && <Field label="Playa name" value={member.playaName} />}
            {member.phone && <Field label="Phone" value={member.phone} />}
            {member.bio && <Field label="Bio" value={member.bio} />}
            {member.yearJoined && <Field label="Year joined" value={String(member.yearJoined)} />}
          </Section>

          {/* Dues */}
          <Section title="Dues">
            {dues.length === 0 ? (
              <p className="text-sm text-court/40">No dues on record.</p>
            ) : (
              <div className="space-y-1 text-sm">
                {dues.map((d, i) => (
                  <div key={i} className="flex justify-between gap-2">
                    <span className="text-court/50">Status</span>
                    <span className="font-medium text-court">{d.paymentStatus ?? "—"}</span>
                  </div>
                ))}
                {owed > 0 && (
                  <div className="flex justify-between gap-2">
                    <span className="text-court/50">Outstanding</span>
                    <span className="font-medium text-sunset">${owed}</span>
                  </div>
                )}
              </div>
            )}
          </Section>
        </div>

        {/* Camp fields + emergency contact */}
        <div className="space-y-4">
          {member.emergencyContactName && (
            <Section title="Emergency contact">
              <Field label="Name" value={member.emergencyContactName} />
              {member.emergencyContactRelationship && (
                <Field label="Relationship" value={member.emergencyContactRelationship} />
              )}
              {member.emergencyContactPhone && (
                <Field label="Phone" value={member.emergencyContactPhone} />
              )}
            </Section>
          )}

          {sheet && (
            <Section title="Camp application">
              {sheet.playa_name && <Field label="Playa name" value={sheet.playa_name} />}
              {sheet.pickleball_level && <Field label="Level" value={sheet.pickleball_level} />}
              {sheet.housing && <Field label="Housing" value={sheet.housing} />}
              {sheet.burns && <Field label="Burns" value={sheet.burns} />}
              {sheet.contribution && <Field label="Contribution" value={sheet.contribution} />}
              {sheet.notes && <Field label="Notes" value={sheet.notes} />}
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <div className="rounded border border-court/15 bg-white px-4 py-3">
      <h2 className="mb-2 font-medium text-sm text-court/50">{title}</h2>
      {children}
    </div>
  );
}

function Field({ label, value }: { label: string; value: string | null }) {
  if (!value) return null;
  return (
    <div className="flex justify-between gap-4 border-b border-court/10 py-1.5 text-sm last:border-0">
      <span className="text-court/50">{label}</span>
      <span className="font-medium text-court">{value}</span>
    </div>
  );
}
