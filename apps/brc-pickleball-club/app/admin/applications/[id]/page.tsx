import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { getSession } from "@/lib/playaos/session";
import { getApplication } from "@/lib/playaos/application";
import { loadApplicationRecord } from "../actions";
import { ApplicationRecord } from "../_components/ApplicationRecord";

export const dynamic = "force-dynamic";
export default async function ApplicationDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const ctx = await getSession();
  if (!ctx) redirect(`/sign-in?return_to=${encodeURIComponent(`/admin/applications/${id}`)}`);
  const application = await getApplication(ctx, id);
  if (!application) notFound();
  const snapshot = await loadApplicationRecord(id);
  return (
    <div className="space-y-4">
      <Link href="/admin/applications" className="link">
        Back to applications
      </Link>
      {snapshot.ok ? (
        <ApplicationRecord
          initial={snapshot.value}
          profileId={ctx.claims.profileId}
          ownerKey={`${ctx.claims.orgId}:${ctx.claims.profileId}:${application.year}`}
        />
      ) : (
        <div role="alert">
          <p>{snapshot.error}</p>
          <Link href={`/admin/applications/${encodeURIComponent(id)}`} className="btn btn-outline">
            Reload application
          </Link>
        </div>
      )}
    </div>
  );
}
