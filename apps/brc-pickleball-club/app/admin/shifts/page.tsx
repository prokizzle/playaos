// app/admin/shifts/page.tsx
import { PageHeader } from "@playaos/ui";
import * as Sentry from "@sentry/nextjs";

import { playaos } from "@/lib/playaos/client";
import { ShiftTable } from "./_components/shift-table";
import { listAll } from "@/lib/playaos/pagination";

export const dynamic = "force-dynamic";

export default async function AdminShiftsPage() {
  const year = new Date().getFullYear();

  // Let shifts throw — an API failure means the page can't render meaningful
  // data, so let the error boundary handle it. Members are best-effort for
  // name resolution; log failures but don't block the page.
  const shifts = await listAll((cursor) => playaos.shifts.list({ year, cursor }));

  const members = await listAll((cursor) => playaos.members.list({ cursor })).catch((err) => {
    Sentry.captureException(err, {
      tags: { kind: "playaos", op: "members-list" },
    });
    return [];
  });

  // Project only the name fields the client needs — avoid serializing full
  // member objects over the RSC boundary.
  const memberById: Record<string, { name?: string | null; firstName?: string | null; lastName?: string | null }> = {};
  for (const m of members) {
    memberById[m.id] = {
      name: m.name,
      firstName: m.firstName,
      lastName: m.lastName,
    };
  }

  return (
    <div>
      <PageHeader
        title="Shifts"
        className="mb-6"
        titleClassName="font-bold text-2xl text-court"
      />
      <ShiftTable shifts={shifts} memberById={memberById} />
    </div>
  );
}
