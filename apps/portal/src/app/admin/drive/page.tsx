import Link from "next/link";

import { requireAdminContext } from "@playa-os/portal-auth/context";
import { GOOGLE_DRIVE_SCOPES } from "@playa-os/portal-data/google/constants";
import { getFilePath, listFiles } from "@playa-os/portal-data/google/drive";
import { hasAllScopes } from "@playa-os/portal-data/google/scopes";
import { getValidGoogleAccessToken } from "@playa-os/portal-data/google/tokens";
import { Button, Card } from "@playaos/ui-kit";
import { ChevronRight, ExternalLink, Eye, FileText, Home } from "lucide-react";
import type { Metadata } from "next";

import { DriveBrowser } from "./drive-browser";
export const metadata: Metadata = {
  title: "Google Drive | Admin",
  description: "Browse Google Drive files",
};

interface PageProps {
  searchParams: Promise<{ folder?: string }>;
}

export default async function AdminDrivePage({ searchParams }: PageProps) {
  const params = await searchParams;
  // V2: admin entry-gate (was requireOrgContext).
  const { userId } = await requireAdminContext();

  const connected = await hasAllScopes(userId, GOOGLE_DRIVE_SCOPES);

  if (!connected) {
    return (
      <div className="space-y-8">
        <div>
          <h1 className="flex items-center gap-2 font-bold text-2xl">
            <FileText className="h-6 w-6 text-primary" />
            Google Drive
          </h1>
          <p className="mt-1 text-base-content/60">Browse your Google Drive files</p>
        </div>

        <Card>
          <div className="py-8 text-center">
            <FileText className="mx-auto mb-4 h-12 w-12 text-base-content/30" />
            <p className="text-base-content/60">Google Drive is not connected.</p>
            <Button asChild variant="primary" size="sm" className="mt-4">
              <Link href="/admin/settings/integrations">
                <ExternalLink className="h-4 w-4" />
                Connect in Settings
              </Link>
            </Button>
          </div>
        </Card>
      </div>
    );
  }

  const accessToken = await getValidGoogleAccessToken(userId);
  const folderId = params.folder;

  const files = await listFiles(accessToken, folderId);

  let breadcrumbs: Array<{ id: string; name: string }> = [];
  if (folderId) {
    breadcrumbs = await getFilePath(accessToken, folderId);
  }

  return (
    <div className="space-y-8">
      <div className="flex items-start justify-between">
        <div>
          <h1 className="flex items-center gap-2 font-bold text-2xl">
            <FileText className="h-6 w-6 text-primary" />
            Google Drive
            <span className="badge badge-outline gap-1">
              <Eye className="h-3 w-3" />
              Read-only
            </span>
          </h1>
          <p className="mt-1 text-base-content/60">Browse your Google Drive files</p>
        </div>
      </div>

      <nav className="flex items-center gap-1 text-sm">
        <Link href="/admin/drive" className="flex items-center gap-1 text-primary hover:underline">
          <Home className="h-3 w-3" />
          My Drive
        </Link>
        {breadcrumbs.map((crumb, i) => {
          const isLast = i === breadcrumbs.length - 1;
          return (
            <span key={crumb.id} className="flex items-center gap-1">
              <ChevronRight className="h-3 w-3 text-base-content/30" />
              {isLast ? (
                <span className="font-medium">{crumb.name}</span>
              ) : (
                <Link href={`/admin/drive?folder=${crumb.id}`} className="text-primary hover:underline">
                  {crumb.name}
                </Link>
              )}
            </span>
          );
        })}
      </nav>

      <Card noPadding>
        <DriveBrowser initialFiles={files} folderId={folderId} />
      </Card>
    </div>
  );
}
