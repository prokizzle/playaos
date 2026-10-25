import { PageHeader } from "@playaos/ui";
import { readAdminApplicationAudit } from "@/lib/playaos/admin-operations";
import { AuditTable } from "./_components/audit-table";
export const dynamic = "force-dynamic";
export default async function AuditPage() {
  const events = await readAdminApplicationAudit();
  return (
    <div>
      <PageHeader title="Audit" className="mb-6" titleClassName="font-bold text-2xl text-court" />
      <AuditTable events={events} />
    </div>
  );
}
