"use client";

import Link from "next/link";

import { type DriveFile, isFolder } from "@playa-os/portal-data/google/drive";
import { Button } from "@playaos/ui-kit";
import { format, parseISO } from "date-fns";
import { ExternalLink, File, Folder } from "lucide-react";

interface FileCardProps {
  file: DriveFile;
}

function formatFileSize(bytes?: string): string {
  if (!bytes) return "";
  const size = Number.parseInt(bytes, 10);
  if (size < 1024) return `${size} B`;
  if (size < 1024 * 1024) return `${Math.round(size / 1024)} KB`;
  return `${(size / (1024 * 1024)).toFixed(1)} MB`;
}

export function FileCard({ file }: FileCardProps) {
  const folder = isFolder(file.mimeType);

  return (
    <div className="card border border-base-300 bg-base-100 transition-colors hover:bg-base-200">
      <div className="card-body gap-2 p-4">
        <div className="flex items-start gap-3">
          {file.iconLink ? (
            // biome-ignore lint/performance/noImgElement: external Google Drive icon URL; fixed size, not LCP-critical
            <img src={file.iconLink} alt="" className="mt-0.5 h-6 w-6" />
          ) : folder ? (
            <Folder className="mt-0.5 h-6 w-6 text-warning" aria-hidden="true" />
          ) : (
            <File className="mt-0.5 h-6 w-6 text-base-content/40" aria-hidden="true" />
          )}

          <div className="min-w-0 flex-1">
            {folder ? (
              <Link href={`/admin/drive?folder=${file.id}`} className="font-semibold hover:text-primary">
                {file.name}
              </Link>
            ) : file.webViewLink ? (
              <a
                href={file.webViewLink}
                target="_blank"
                rel="noopener noreferrer"
                className="font-semibold hover:text-primary"
              >
                {file.name}
              </a>
            ) : (
              // No webViewLink — render plain text so we don't emit a broken
              // anchor that 404s the user back to the Drive root.
              <span className="font-semibold">{file.name}</span>
            )}

            <div className="mt-1 flex flex-wrap items-center gap-3 text-base-content/50 text-xs">
              {file.modifiedTime && <span>{format(parseISO(file.modifiedTime), "MMM d, yyyy")}</span>}
              {file.size && <span>{formatFileSize(file.size)}</span>}
            </div>
          </div>

          {!folder && file.webViewLink && (
            <Button asChild variant="ghost" size="xs">
              <a
                href={file.webViewLink}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Open ${file.name} in Google Drive`}
              >
                <ExternalLink className="h-3 w-3" aria-hidden="true" />
              </a>
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
