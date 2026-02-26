import Link from "next/link";

import { ChevronRight, ExternalLink, Eye, FileText, Home, Settings } from "lucide-react";
import type { Metadata } from "next";

import { GOOGLE_DRIVE_SCOPES } from "@/lib/google/constants";
import { getFilePath, listFiles } from "@/lib/google/drive";
import { hasAllScopes } from "@/lib/google/scopes";
import { getValidGoogleAccessToken } from "@/lib/google/tokens";
import { createClient, createServiceClient } from "@/lib/supabase/server";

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
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const serviceClient = createServiceClient();
  const connected = await hasAllScopes(serviceClient, user.id, GOOGLE_DRIVE_SCOPES);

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

        <div className="rounded-lg border py-12 text-center">
          <FileText className="mx-auto mb-4 h-12 w-12 text-base-content/30" />
          <p className="text-base-content/60">Google Drive is not connected.</p>
          <Link href="/admin/settings/integrations" className="btn btn-primary btn-sm mt-4">
            <ExternalLink className="h-4 w-4" />
            Connect in Settings
          </Link>
        </div>
      </div>
    );
  }

  const accessToken = await getValidGoogleAccessToken(serviceClient, user.id);
  const folderId = params.folder;

  const files = await listFiles(accessToken, folderId);

  // Build breadcrumbs if inside a folder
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
        <Link href="/admin/settings/google-data" className="btn btn-ghost btn-sm">
          <Settings className="h-4 w-4" />
          Data Management
        </Link>
      </div>

      {/* Breadcrumbs */}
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

      <DriveBrowser initialFiles={files} folderId={folderId} />
    </div>
  );
}
