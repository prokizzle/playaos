// app/admin/dues/page.tsx
import { redirect } from "next/navigation";
import { readAdminCampYear } from "@/lib/playaos/admin-context";
import { getSession } from "@/lib/playaos/session";
import { PageHeader } from "@playaos/ui";

import { readAdminDuesSnapshot } from "@/lib/playaos/admin-dues";
import { AdminDuesPanel } from "./_components/AdminDuesPanel";

export const dynamic = "force-dynamic";

export default async function DuesPage() {
  const ctx = await getSession();
  if (!ctx) redirect("/sign-in?return_to=/admin");
  const year = await readAdminCampYear(ctx);
  const { members, payers } = await readAdminDuesSnapshot(ctx, year);

  const subjectKey = `${ctx.claims.orgId}:${ctx.claims.profileId}:${year}`;
  return (
    <div>
      <PageHeader title="Dues" className="mb-6" titleClassName="font-bold text-2xl text-court" />
      <AdminDuesPanel initialMembers={members} initialPayers={payers} subjectKey={subjectKey} />
    </div>
  );
}
