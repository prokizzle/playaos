/**
 * Admin member-photo ZIP export consumer (PLA-1217).
 *
 * Reads `{ jobId, orgId, eventId }` from the `photo_export` queue, fetches each member's
 * photo, and streams a ZIP (photos + a members CSV) into the PRIVATE
 * `photo-exports` bucket. The request API returns a signed URL for the object;
 * nothing here is public (ADR-098).
 *
 * Edge Functions cannot import `@playa-os/portal-data`, so the member set is
 * resolved by the producer at request time and stored on the job row as
 * `profile_ids` — the archive matches what the admin saw.
 *
 * I/O is injected (`PhotoExportDeps`) so the orchestration is unit-testable
 * without hitting Storage or the network; the default deps lazy-import the
 * service-role Supabase client and `fflate` (a top-level `https://esm.sh`
 * import would break the Node vitest run, which only supports `file:`/`data:`).
 */

import { readEventId } from "./event-scope.ts";

export const PHOTO_EXPORT_BUCKET = "photo-exports";
/** Cap so a huge camp cannot OOM the isolate (fflate builds the archive in memory). */
export const MAX_ARCHIVE_BYTES = 200 * 1024 * 1024;

interface PhotoExportMessage {
  type: "photo_export";
  jobId: string;
  orgId: string;
  eventId?: string;
  retryCount: number;
}

/** Shown on a job row created before exports were event-scoped (playa-0i3qp.11.4.5). */
export const LEGACY_JOB_ERROR =
  "This export was requested before exports were scoped to an event. Request it again for an event.";

export interface PhotoExportJob {
  id: string;
  org_id: string;
  status: string;
  profile_ids: string[] | null;
  file_name: string;
  /** `eventId` is the canonical event; legacy rows carry only `year` (or nothing). */
  filters?: { eventId?: string; year?: number };
}

export interface PhotoExportProfile {
  id: string;
  first_name: string | null;
  last_name: string | null;
  email: string | null;
  profile_photo_path: string | null;
  profile_photo_original_path?: string | null;
  name?: string | null;
  role?: string | null;
  status?: string | null;
  attendance_response?: string | null;
  photo_filename?: string;
  photo_export_error?: string;
}

export interface PhotoExportJobPatch {
  status?: string;
  photos_included?: number;
  photos_missing?: number;
  photos_failed?: number;
  storage_path?: string | null;
  file_size_bytes?: number | null;
  error_message?: string | null;
  started_at?: string | null;
  completed_at?: string | null;
}

export interface PhotoExportDeps {
  getJob(jobId: string, orgId: string): Promise<PhotoExportJob | null>;
  updateJob(
    id: string,
    orgId: string,
    patch: PhotoExportJobPatch,
  ): Promise<void>;
  /** Profiles in `ids`, each annotated with its attendance response for `eventId`. */
  listProfiles(
    orgId: string,
    ids: string[],
    eventId: string,
  ): Promise<PhotoExportProfile[]>;
  uploadArchive(path: string, bytes: Uint8Array): Promise<void>;
  fetchPhoto(
    url: string,
  ): Promise<{ bytes: Uint8Array; contentType: string | null }>;
  /** Stored (uncompressed) ZIP of `files`, keyed by path. */
  buildZip(files: Record<string, Uint8Array>): Uint8Array;
  /** Abort the whole build once the archive would exceed this many bytes. */
  maxArchiveBytes: number;
}

async function createDefaultDeps(): Promise<PhotoExportDeps> {
  const supabaseUrl = Deno.env.get("SUPABASE_URL");
  const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
  if (!supabaseUrl || !serviceRoleKey) {
    throw new Error("Missing SUPABASE_URL or SUPABASE_SERVICE_ROLE_KEY");
  }
  const { createClient } = await import(
    "https://esm.sh/@supabase/supabase-js@2"
  );
  const { zipSync } = await import("https://esm.sh/fflate@0.8.2");
  const supabase = createClient(supabaseUrl, serviceRoleKey);

  return {
    buildZip: (files) => zipSync(files, { level: 0 }),
    maxArchiveBytes: MAX_ARCHIVE_BYTES,
    async getJob(jobId, orgId) {
      const { data, error } = await supabase
        .from("member_photo_export_jobs")
        .select("id, org_id, status, profile_ids, file_name, filters")
        .eq("id", jobId)
        .eq("org_id", orgId)
        .maybeSingle();
      if (error) throw new Error(`Failed to load export job: ${error.message}`);
      return (data as PhotoExportJob | null) ?? null;
    },
    async updateJob(id, orgId, patch) {
      const { error } = await supabase
        .from("member_photo_export_jobs")
        .update(patch)
        .eq("id", id)
        .eq("org_id", orgId);
      if (error) {
        throw new Error(`Failed to update export job: ${error.message}`);
      }
    },
    async listProfiles(orgId, ids, eventId) {
      if (ids.length === 0) return [];
      const { data, error } = await supabase
        .from("profiles")
        .select(
          "id, name, first_name, last_name, email, role, status, profile_photo_path, profile_photo_original_path",
        )
        .eq("org_id", orgId)
        .in("id", ids);
      if (error) throw new Error(`Failed to load profiles: ${error.message}`);
      const rows = (data ?? []) as PhotoExportProfile[];
      const { data: attendance, error: attendanceError } = await supabase
        .from("event_participations")
        .select("profile_id, attendance_response")
        .eq("org_id", orgId)
        .eq("event_id", eventId)
        .in("profile_id", ids);
      if (attendanceError) {
        throw new Error(
          `Failed to load attendance: ${attendanceError.message}`,
        );
      }
      const byMember = new Map(
        (attendance ?? []).map((
          row: { profile_id: string; attendance_response: string | null },
        ) => [row.profile_id, row.attendance_response]),
      );
      for (const row of rows) {
        row.attendance_response = byMember.get(row.id) ?? null;
      }
      return rows;
    },
    async uploadArchive(path, bytes) {
      const { error } = await supabase.storage
        .from(PHOTO_EXPORT_BUCKET)
        .upload(path, bytes, { contentType: "application/zip", upsert: true });
      if (error) throw new Error(`Failed to upload archive: ${error.message}`);
    },
    async fetchPhoto(url) {
      let path = url;
      if (url.includes("://")) {
        const parsed = new URL(url);
        const marker = "/photos/";
        const offset = parsed.pathname.indexOf(marker);
        if (offset < 0) throw new Error("Photo is not in the photos bucket");
        path = decodeURIComponent(
          parsed.pathname.slice(offset + marker.length),
        );
      }
      path = path.replace(/^\/?photos\//, "");
      if (
        path.split("/").some((part) => part === ".." || part === ".") ||
        path.startsWith("/")
      ) throw new Error("Invalid photo path");
      const { data, error } = await supabase.storage.from("photos").download(
        path,
      );
      if (error || !data) {
        throw new Error(
          `Photo download failed: ${error?.message ?? "missing"}`,
        );
      }
      return {
        bytes: new Uint8Array(await data.arrayBuffer()),
        contentType: data.type,
      };
    },
  };
}

/** Spreadsheet-safe CSV field: quote/escape, and neutralise formula lead-ins. */
export function csvEscape(value: string): string {
  const safe = /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
  return `"${safe.replace(/"/g, '""')}"`;
}

export function extensionFor(contentType: string | null, url: string): string {
  const type = (contentType ?? "").toLowerCase();
  if (type.includes("image/png")) return "png";
  if (type.includes("image/webp")) return "webp";
  if (type.includes("image/jpeg") || type.includes("image/jpg")) return "jpg";
  const match = /\.([a-z0-9]{2,4})(?:\?|#|$)/i.exec(url);
  return match ? match[1].toLowerCase() : "jpg";
}

function slug(value: string | null): string {
  return (value ?? "").trim().replace(/[^a-zA-Z0-9]+/g, "-").replace(
    /^-+|-+$/g,
    "",
  ).toLowerCase();
}

/** `001-lastname-firstname.jpg` — the index prefix keeps duplicates unique. */
export function photoFileName(
  profile: PhotoExportProfile,
  index: number,
  ext: string,
): string {
  const parts = [
    String(index + 1).padStart(3, "0"),
    slug(profile.last_name) || "member",
    slug(profile.first_name),
  ]
    .filter(Boolean)
    .join("-");
  return `photos/${parts}.${ext}`;
}

export function buildMemberCsv(profiles: PhotoExportProfile[]): string {
  const header = [
    "first_name",
    "last_name",
    "email",
    "has_photo",
    "member_id",
    "name",
    "role",
    "status",
    "attendance_response",
    "photo_filename",
    "missing_photo_reason",
  ].join(",");
  const rows = profiles.map((p) =>
    [
      p.first_name ?? "",
      p.last_name ?? "",
      p.email ?? "",
      p.profile_photo_original_path || p.profile_photo_path ? "yes" : "no",
      p.id,
      p.name ?? [p.first_name, p.last_name].filter(Boolean).join(" "),
      p.role ?? "",
      p.status ?? "",
      p.attendance_response ?? "",
      p.photo_filename ?? "",
      p.photo_export_error ?? "",
    ].map(csvEscape).join(",")
  );
  return [header, ...rows].join("\r\n") + "\r\n";
}

export async function processPhotoExportMessage(
  message: Record<string, unknown>,
  deps?: PhotoExportDeps,
): Promise<void> {
  // Validate event identity first: a malformed eventId must fail and retry to the DLQ, not
  // build an archive.
  const messageEventId = readEventId(message);
  const resolved = deps ?? (await createDefaultDeps());
  const msg = message as unknown as PhotoExportMessage;
  const job = await resolved.getJob(msg.jobId, msg.orgId);
  if (!job) {
    console.warn(
      `photo-export: job ${msg.jobId} not found for org ${msg.orgId}; dropping`,
    );
    return;
  }
  if (job.status === "completed") return;

  // The job row is the source of truth for its event (the producer verified it belongs to
  // the org). A legacy row has no event: never infer one from its year. Fail it for good
  // instead of retrying, so the admin sees why and re-requests it for an event.
  const eventId = job.filters?.eventId;
  if (!eventId) {
    await resolved.updateJob(job.id, job.org_id, {
      status: "failed",
      error_message: LEGACY_JOB_ERROR,
    });
    return;
  }
  if (messageEventId !== undefined && messageEventId !== eventId) {
    throw new Error("photo-export: message event does not match job");
  }

  await resolved.updateJob(job.id, job.org_id, {
    status: "processing",
    started_at: new Date().toISOString(),
    error_message: null,
  });

  try {
    const profiles = (await resolved.listProfiles(
      job.org_id,
      job.profile_ids ?? [],
      eventId,
    )).map((profile) => ({
      ...profile,
      photo_filename: "",
      photo_export_error: "",
    }));
    const files: Record<string, Uint8Array> = {};
    let included = 0;
    let missing = 0;
    let failed = 0;
    let totalBytes = 0;

    for (const [index, profile] of profiles.entries()) {
      const photoPath = profile.profile_photo_original_path ||
        profile.profile_photo_path;
      if (!photoPath) {
        missing++;
        profile.photo_export_error = "No profile photo uploaded";
        continue;
      }
      let photo: { bytes: Uint8Array; contentType: string | null };
      try {
        photo = await resolved.fetchPhoto(photoPath);
      } catch (err) {
        failed++;
        profile.photo_export_error = "Photo download failed";
        console.error(
          `photo-export: skipping photo for profile ${profile.id}`,
          err,
        );
        continue;
      }
      // The cap aborts the whole build — checked outside the per-photo catch so an
      // over-size archive fails the job instead of being counted as a photo error.
      if (totalBytes + photo.bytes.length > resolved.maxArchiveBytes) {
        throw new Error(`Archive exceeds ${resolved.maxArchiveBytes} bytes`);
      }
      totalBytes += photo.bytes.length;
      const ext = extensionFor(photo.contentType, photoPath);
      profile.photo_filename = photoFileName(profile, index, ext);
      files[profile.photo_filename] = photo.bytes;
      included++;
    }

    files["members.csv"] = new TextEncoder().encode(buildMemberCsv(profiles));
    const zip = resolved.buildZip(files);
    const storagePath = `${job.org_id}/${job.id}.zip`;
    await resolved.uploadArchive(storagePath, zip);

    await resolved.updateJob(job.id, job.org_id, {
      status: "completed",
      photos_included: included,
      photos_missing: missing,
      photos_failed: failed,
      storage_path: storagePath,
      file_size_bytes: zip.length,
      error_message: null,
      completed_at: new Date().toISOString(),
    });
  } catch (err) {
    const reason = err instanceof Error ? err.message : "Unknown error";
    await resolved.updateJob(job.id, job.org_id, {
      status: "failed",
      error_message: reason,
    });
    throw err;
  }
}
