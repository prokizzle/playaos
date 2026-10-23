"use client";

import { useCallback, useEffect, useMemo, useState } from "react";

import { useRouter } from "next/navigation";

import { Download, FileArchive, ImageOff, Loader2 } from "lucide-react";

import { useRealtimeChannel } from "@/hooks/use-realtime-channel";
import { useVisiblePolling } from "@/hooks/use-visible-polling";
import { usePlayaosBackend } from "@/lib/playaos/backend-context";
import { createClient } from "@/lib/supabase/client";
import { cn } from "@/lib/utils";

export interface PhotoGalleryMember {
  id: string;
  name: string | null;
  email: string;
  role: string | null;
  status: string | null;
  attendanceResponse: string | null;
  storagePath: string | null;
  displayPhotoUrl: string | null;
}

export interface PhotoExportJob {
  id: string;
  status: string;
  totalMembers: number;
  photosExported: number;
  missingPhotos: number;
  failedPhotos: number;
  fileName: string | null;
  errorMessage: string | null;
  createdAt: string;
  startedAt: string | null;
  completedAt: string | null;
}

interface MemberPhotoFilters {
  role: string | null;
  status: string | null;
  attending: "true" | "all" | null;
  q: string;
}

interface PhotoGalleryProps {
  members: PhotoGalleryMember[];
  filters: MemberPhotoFilters;
  initialJobs: PhotoExportJob[];
  currentUserId: string;
  apiBackend?: boolean;
}

interface RealtimePhotoExportJobRow {
  id: string;
  status: string;
  total_members: number;
  photos_exported: number;
  missing_photos: number;
  failed_photos: number;
  file_name: string | null;
  error_message: string | null;
  created_at: string;
  started_at: string | null;
  completed_at: string | null;
}

const DOWNLOAD_TIMEOUT_MS = 60_000;

function normalizeRealtimeJob(row: RealtimePhotoExportJobRow): PhotoExportJob {
  return {
    id: row.id,
    status: row.status,
    totalMembers: row.total_members,
    photosExported: row.photos_exported,
    missingPhotos: row.missing_photos,
    failedPhotos: row.failed_photos,
    fileName: row.file_name,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    startedAt: row.started_at,
    completedAt: row.completed_at,
  };
}

function getInitials(member: Pick<PhotoGalleryMember, "name" | "email">) {
  const source = member.name || member.email;
  return source
    .split(/[\s@.]+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0]?.toUpperCase())
    .join("");
}

async function getAccessToken() {
  const supabase = createClient();
  const {
    data: { session },
    error,
  } = await supabase.auth.getSession();
  if (error || !session) return null;
  return session?.access_token ?? null;
}

function saveBlob(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  URL.revokeObjectURL(url);
}

function getFilename(response: Response, fallback: string) {
  const disposition = response.headers.get("Content-Disposition");
  const match = disposition?.match(/filename="([^"]+)"/);
  return match?.[1] ?? fallback;
}

function LegacyPhotoJobUpdates({
  currentUserId,
  mergeJob,
}: {
  currentUserId: string;
  mergeJob: (job: PhotoExportJob) => void;
}) {
  const createChannel = useCallback(
    (supabase: ReturnType<typeof createClient>) =>
      supabase.channel("photo-export-jobs").on(
        "postgres_changes",
        {
          event: "*",
          schema: "public",
          table: "photo_export_jobs",
          filter: `requested_by_user_id=eq.${currentUserId}`,
        },
        (payload) => {
          if (payload.eventType === "DELETE") return;
          mergeJob(normalizeRealtimeJob(payload.new as RealtimePhotoExportJobRow));
        },
      ),
    [currentUserId, mergeJob],
  );

  useRealtimeChannel({ name: "photo-export-jobs", createChannel, deps: [currentUserId, mergeJob] });

  return null;
}

export function MemberPhotoGallery({
  members,
  filters,
  initialJobs,
  currentUserId,
  apiBackend: suppliedApiBackend = false,
}: PhotoGalleryProps) {
  const backend = usePlayaosBackend();
  const apiBackend = suppliedApiBackend || backend === "playaos";
  const router = useRouter();
  const requestHeaders = async (): Promise<Record<string, string>> => {
    if (apiBackend) return {};
    const token = await getAccessToken();
    if (!token) throw new Error("Your session expired. Sign in again and retry.");
    return { Authorization: `Bearer ${token}` };
  };
  const [jobs, setJobs] = useState<PhotoExportJob[]>(initialJobs);
  const [busyMemberId, setBusyMemberId] = useState<string | null>(null);
  const [busyJobId, setBusyJobId] = useState<string | null>(null);
  const [isCreatingJob, setIsCreatingJob] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const photoCount = useMemo(() => members.filter((member) => member.storagePath).length, [members]);
  const missingCount = members.length - photoCount;

  const mergeJob = useCallback((job: PhotoExportJob) => {
    setJobs((prev) => {
      const existingIndex = prev.findIndex((item) => item.id === job.id);
      if (existingIndex === -1) return [job, ...prev].slice(0, 5);
      const next = [...prev];
      next[existingIndex] = job;
      return next;
    });
  }, []);

  useEffect(() => {
    setJobs(initialJobs);
  }, [initialJobs]);
  useVisiblePolling(() => router.refresh(), apiBackend);

  const downloadFromApi = async (url: string, fallbackFilename: string) => {
    const headers = await requestHeaders();

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
    try {
      const response = await fetch(url, {
        headers,
        signal: controller.signal,
      });
      if (!response.ok) {
        const body = (await response.json().catch(() => null)) as { error?: string } | null;
        throw new Error(body?.error ?? "Download failed");
      }

      saveBlob(await response.blob(), getFilename(response, fallbackFilename));
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new Error("Download timed out. Try again.");
      }
      throw err;
    } finally {
      window.clearTimeout(timeoutId);
    }
  };

  const downloadZipFromSignedUrl = async (job: PhotoExportJob) => {
    const headers = await requestHeaders();

    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
    try {
      const response = await fetch(`/api/admin/members/photos/jobs/${job.id}/download-url`, {
        headers,
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => null)) as {
        url?: string;
        filename?: string;
        error?: string;
      } | null;
      if (!response.ok || !body?.url) throw new Error(body?.error ?? "Failed to prepare ZIP download");

      const anchor = document.createElement("a");
      anchor.href = body.url;
      anchor.download = body.filename ?? job.fileName ?? "member-photos.zip";
      anchor.rel = "noopener";
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
    } catch (err) {
      if (err instanceof DOMException && err.name === "AbortError") {
        throw new Error("Download timed out. Try again.");
      }
      throw err;
    } finally {
      window.clearTimeout(timeoutId);
    }
  };

  const handleDownloadMember = async (member: PhotoGalleryMember) => {
    setErrorMessage(null);
    setBusyMemberId(member.id);
    try {
      await downloadFromApi(`/api/admin/members/photos/${member.id}`, `${member.name ?? member.email}.jpg`);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to download profile photo");
    } finally {
      setBusyMemberId(null);
    }
  };

  const handleCreateZipJob = async () => {
    setErrorMessage(null);
    setIsCreatingJob(true);
    const controller = new AbortController();
    const timeoutId = window.setTimeout(() => controller.abort(), DOWNLOAD_TIMEOUT_MS);
    try {
      const headers = await requestHeaders();

      const response = await fetch("/api/admin/members/photos/jobs", {
        method: "POST",
        headers: {
          ...headers,
          "Content-Type": "application/json",
        },
        body: JSON.stringify(filters),
        signal: controller.signal,
      });
      const body = (await response.json().catch(() => null)) as {
        jobId?: string;
        status?: string;
        createdAt?: string;
        error?: string;
      } | null;
      if (!response.ok || !body?.jobId) throw new Error(body?.error ?? "Failed to queue ZIP export");
      if (apiBackend) router.refresh();
      mergeJob({
        id: body.jobId,
        status: body.status ?? "queued",
        totalMembers: 0,
        photosExported: 0,
        missingPhotos: 0,
        failedPhotos: 0,
        fileName: null,
        errorMessage: null,
        createdAt: body.createdAt ?? new Date().toISOString(),
        startedAt: null,
        completedAt: null,
      });
    } catch (err) {
      setErrorMessage(
        err instanceof DOMException && err.name === "AbortError"
          ? "Request timed out. Try again."
          : err instanceof Error
            ? err.message
            : "Failed to queue ZIP export",
      );
    } finally {
      window.clearTimeout(timeoutId);
      setIsCreatingJob(false);
    }
  };

  const handleDownloadJob = async (job: PhotoExportJob) => {
    if (busyJobId === job.id) return;
    setErrorMessage(null);
    setBusyJobId(job.id);
    try {
      await downloadZipFromSignedUrl(job);
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : "Failed to download ZIP export");
    } finally {
      setBusyJobId(null);
    }
  };

  return (
    <div className="space-y-6">
      {!apiBackend && <LegacyPhotoJobUpdates currentUserId={currentUserId} mergeJob={mergeJob} />}
      {errorMessage ? (
        <div className="alert alert-error" role="alert">
          {errorMessage}
        </div>
      ) : null}

      <section className="grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="card bg-base-200 shadow">
          <div className="card-body">
            <div className="stat-title">Members</div>
            <div className="stat-value text-2xl">{members.length}</div>
          </div>
        </div>
        <div className="card bg-base-200 shadow">
          <div className="card-body">
            <div className="stat-title">With photos</div>
            <div className="stat-value text-2xl text-success">{photoCount}</div>
          </div>
        </div>
        <div className="card bg-base-200 shadow">
          <div className="card-body">
            <div className="stat-title">Missing photos</div>
            <div className="stat-value text-2xl text-warning">{missingCount}</div>
          </div>
        </div>
      </section>

      <section className="card bg-base-100 shadow">
        <div className="card-body border-base-300 border-b">
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h2 className="card-title">ZIP Export</h2>
              <p className="text-base-content/60 text-sm">Queued exports run in the background.</p>
            </div>
            <button
              type="button"
              className="btn btn-primary gap-2"
              onClick={handleCreateZipJob}
              disabled={isCreatingJob || members.length === 0}
            >
              {isCreatingJob ? (
                <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
              ) : (
                <FileArchive className="h-4 w-4" aria-hidden="true" />
              )}
              Download all
            </button>
          </div>
        </div>
        <div className="card-body">
          {jobs.length === 0 ? (
            <p className="text-base-content/60 text-sm">No recent photo exports.</p>
          ) : (
            <div className="space-y-3">
              {jobs.map((job) => (
                <div
                  key={job.id}
                  className="flex flex-col gap-3 rounded border border-base-300 p-3 sm:flex-row sm:items-center"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={cn(
                          "badge badge-sm",
                          job.status === "completed" && "badge-success",
                          job.status === "failed" && "badge-error",
                          job.status === "processing" && "badge-info",
                          job.status === "queued" && "badge-warning",
                        )}
                      >
                        {job.status}
                      </span>
                      <span className="font-medium text-sm">{job.fileName ?? `Export ${job.id.slice(0, 8)}`}</span>
                    </div>
                    <p className="mt-1 text-base-content/60 text-sm">
                      {job.photosExported} exported, {job.missingPhotos} missing, {job.failedPhotos} failed
                      {job.totalMembers ? ` of ${job.totalMembers}` : ""}
                    </p>
                    {job.errorMessage ? <p className="mt-1 text-error text-sm">{job.errorMessage}</p> : null}
                  </div>
                  {job.status === "completed" ? (
                    <button
                      type="button"
                      className="btn btn-outline btn-sm gap-2"
                      onClick={() => handleDownloadJob(job)}
                      disabled={busyJobId === job.id}
                    >
                      {busyJobId === job.id ? (
                        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      ) : (
                        <Download className="h-4 w-4" aria-hidden="true" />
                      )}
                      ZIP
                    </button>
                  ) : job.status === "failed" ? (
                    <span className="text-error text-sm">Failed</span>
                  ) : (
                    <span className="inline-flex items-center gap-2 text-base-content/60 text-sm">
                      <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                      {job.status === "queued" ? "Queued" : "Processing"}
                    </span>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      </section>

      <section className="grid grid-cols-1 gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {members.map((member) => (
          <article key={member.id} className="card bg-base-100 shadow">
            <div className="aspect-[4/3] overflow-hidden bg-base-200">
              {member.displayPhotoUrl ? (
                // biome-ignore lint/performance/noImgElement: Supabase profile URLs are already optimized upstream.
                <img
                  src={member.displayPhotoUrl}
                  alt={member.name ? `${member.name} profile` : `${member.email} profile`}
                  className="h-full w-full object-cover"
                  loading="lazy"
                  decoding="async"
                />
              ) : (
                <div
                  className="flex h-full w-full flex-col items-center justify-center gap-2 text-base-content/50"
                  role="img"
                  aria-label={`Member photo unavailable, initials ${getInitials(member)}`}
                >
                  <ImageOff className="h-8 w-8" aria-hidden="true" />
                  <span className="font-semibold text-lg">{getInitials(member)}</span>
                </div>
              )}
            </div>
            <div className="card-body gap-3">
              <div className="min-w-0">
                <h3 className="truncate font-semibold">{member.name ?? "Unnamed member"}</h3>
                <p className="truncate text-base-content/60 text-sm">{member.email}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                {member.role ? <span className="badge badge-ghost badge-sm">{member.role}</span> : null}
                {member.status ? <span className="badge badge-outline badge-sm">{member.status}</span> : null}
                {!member.storagePath ? <span className="badge badge-warning badge-sm">Missing photo</span> : null}
              </div>
              <div className="card-actions justify-end">
                <button
                  type="button"
                  className="btn btn-outline btn-sm gap-2"
                  onClick={() => handleDownloadMember(member)}
                  disabled={!member.storagePath || busyMemberId === member.id}
                >
                  {busyMemberId === member.id ? (
                    <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" />
                  ) : (
                    <Download className="h-4 w-4" aria-hidden="true" />
                  )}
                  Photo
                </button>
              </div>
            </div>
          </article>
        ))}
      </section>
    </div>
  );
}
