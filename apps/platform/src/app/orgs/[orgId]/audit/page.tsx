import Link from "next/link";

import { AuditTimeline, Button, Card, PageHeader } from "@playaos/ui-kit";

import { requireOrgAccess, requirePlatformUser } from "@/lib/platform-auth";

import { getOrgAuditTimeline } from "./data";

export const dynamic = "force-dynamic";

interface OrgAuditProps {
  params: Promise<{ orgId: string }>;
}

export default async function OrgAuditPage({ params }: OrgAuditProps) {
  const { orgId } = await params;
  const user = await requirePlatformUser();

  // Owner OR super_admin of the target org (canonical platform authz).
  const org = await requireOrgAccess(orgId, user.id);
  if (!org) {
    return (
      <div className="mx-auto max-w-3xl">
        <PageHeader title="Audit" className="mb-6" />
        <p className="text-base-content/60">Organization not found.</p>
      </div>
    );
  }

  const { emailLogs, webhookLogs } = await getOrgAuditTimeline(orgId);

  return (
    <div className="mx-auto max-w-3xl">
      <PageHeader
        title="Audit"
        subtitle="Webhook and email activity for this organization (read-only)."
        className="mb-6"
        actions={
          <Button asChild variant="ghost" size="sm">
            <Link href={`/orgs/${orgId}/settings`}>Settings</Link>
          </Button>
        }
      />

      <Card title="Activity timeline" className="shadow-sm" noPadding>
        <div className="p-6">
          <AuditTimeline emailLogs={emailLogs} webhookLogs={webhookLogs} />
        </div>
      </Card>
    </div>
  );
}
