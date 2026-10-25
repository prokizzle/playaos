// app/admin/announcements/page.tsx
import { requireOperationsAdmin } from "@/lib/playaos/admin-operations";
import { PageHeader } from "@playaos/ui";
import { AnnounceForm } from "./_components/AnnounceForm";

export const dynamic = "force-dynamic";

export default async function AnnouncementsPage() {
  await requireOperationsAdmin();
  return (
    <div>
      <PageHeader title="Announcements" className="mb-6" titleClassName="font-bold text-2xl text-court" />
      <p className="mb-4 text-sm text-court/60">
        Send an email blast to camp members. Use dry run to preview before sending.
      </p>
      <AnnounceForm />
    </div>
  );
}
