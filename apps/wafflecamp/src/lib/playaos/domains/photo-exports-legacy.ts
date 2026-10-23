import { sanitizePhotoExportFilename } from "@/lib/admin/photo-export-download";
import { ActionError, ConflictError, ForbiddenError, NotFoundError } from "@/lib/errors/errors";
import { logError } from "@/lib/errors/logger";
import { ADMIN_LEVEL_ROLES, hasProfileRole } from "@/lib/queries";
import { createServiceClient } from "@/lib/supabase/server";

import type { PhotoExportFilters } from "./photo-exports";

async function adminClient(actorId: string) {
  const client = createServiceClient();
  if (!(await hasProfileRole(client, actorId, ADMIN_LEVEL_ROLES))) throw new ForbiddenError("Admin access required");
  return client;
}
export async function createExport(filters: PhotoExportFilters, actorId: string) {
  const client = await adminClient(actorId);
  const { data: job, error } = await client
    .from("photo_export_jobs")
    .insert({ requested_by_user_id: actorId, filters: { ...filters } })
    .select("id, status, created_at")
    .single();
  if (error) throw error;
  const { error: queueError } = await client.rpc("photo_export_queue_send", {
    payload: { type: "member_photo_export", jobId: job.id },
  });
  if (queueError) {
    const { error: updateError } = await client
      .from("photo_export_jobs")
      .update({
        status: "failed",
        error_message: "Failed to enqueue photo export job",
        completed_at: new Date().toISOString(),
      })
      .eq("id", job.id);
    if (updateError)
      logError(updateError, {
        action: "POST /api/admin/members/photos/jobs",
        extra: { jobId: job.id, context: "marking job failed after queue error" },
      });
    throw queueError;
  }
  return { jobId: job.id, status: job.status, createdAt: job.created_at };
}
export async function getExport(jobId: string, actorId: string) {
  const client = await adminClient(actorId);
  const { data: job, error } = await client
    .from("photo_export_jobs")
    .select(
      "id, status, total_members, photos_exported, missing_photos, failed_photos, file_name, error_message, created_at, started_at, completed_at",
    )
    .eq("id", jobId)
    .eq("requested_by_user_id", actorId)
    .maybeSingle();
  if (error) throw error;
  if (!job) throw new NotFoundError("Photo export job");
  return {
    id: job.id,
    status: job.status,
    totalMembers: job.total_members,
    photosExported: job.photos_exported,
    missingPhotos: job.missing_photos,
    failedPhotos: job.failed_photos,
    fileName: job.file_name,
    errorMessage: job.error_message,
    createdAt: job.created_at,
    startedAt: job.started_at,
    completedAt: job.completed_at,
  };
}
async function downloadJob(jobId: string, actorId: string) {
  const client = await adminClient(actorId);
  const { data: job, error } = await client
    .from("photo_export_jobs")
    .select("id, status, storage_path, file_name")
    .eq("id", jobId)
    .eq("requested_by_user_id", actorId)
    .maybeSingle();
  if (error) throw error;
  if (!job) throw new NotFoundError("Photo export job");
  if (job.status !== "completed" || !job.storage_path) throw new ConflictError("Photo export is not ready");
  return {
    client,
    path: job.storage_path,
    filename: sanitizePhotoExportFilename(job.file_name ?? `member-photos-${job.id}.zip`),
  };
}
export async function downloadExportUrl(jobId: string, actorId: string) {
  const { client, path, filename } = await downloadJob(jobId, actorId);
  const { data, error } = await client.storage.from("photo-exports").createSignedUrl(path, 300, { download: filename });
  if (error || !data?.signedUrl) throw new ActionError("Failed to prepare photo export download", "DATABASE");
  return { url: data.signedUrl, filename, expiresIn: 300 };
}
export async function downloadExport(jobId: string, actorId: string) {
  const { client, path, filename } = await downloadJob(jobId, actorId);
  const { data: file, error } = await client.storage.from("photo-exports").download(path);
  if (error || !file) throw new ActionError("Failed to download photo export", "DATABASE");
  return { file, filename };
}

export async function getGallery(
  filters: import("@/lib/admin/member-photo-export").MemberPhotoFilters,
  actorId: string,
) {
  const { listMemberPhotoRows } = await import("@/lib/admin/member-photo-export");
  const client = createServiceClient();
  const [members, jobs] = await Promise.all([
    listMemberPhotoRows(client, filters),
    client
      .from("photo_export_jobs")
      .select(
        "id, status, total_members, photos_exported, missing_photos, failed_photos, file_name, error_message, created_at, started_at, completed_at",
      )
      .eq("requested_by_user_id", actorId)
      .order("created_at", { ascending: false })
      .limit(5),
  ]);
  if (jobs.error) throw jobs.error;
  return {
    members: members.map((member) => ({
      id: member.id,
      name: member.name,
      email: member.email,
      role: member.role,
      status: member.status,
      attendanceResponse: member.attendanceResponse,
      storagePath: member.storagePath,
      displayPhotoUrl: member.profilePhotoPath?.startsWith("http")
        ? member.profilePhotoPath
        : member.storagePath
          ? client.storage.from("photos").getPublicUrl(member.storagePath).data.publicUrl
          : null,
    })),
    jobs: (jobs.data ?? []).map((job) => ({
      id: job.id,
      status: job.status,
      totalMembers: job.total_members,
      photosExported: job.photos_exported,
      missingPhotos: job.missing_photos,
      failedPhotos: job.failed_photos,
      fileName: job.file_name,
      errorMessage: job.error_message,
      createdAt: job.created_at,
      startedAt: job.started_at,
      completedAt: job.completed_at,
    })),
  };
}
