import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

import { createStoredZip } from "./create-zip.ts";

export interface MemberPhotoFilters {
  role?: string | null;
  status?: string | null;
  attending?: "true" | "all" | null;
  q?: string | null;
}

export interface MemberPhotoRow {
  id: string;
  name: string | null;
  firstName: string | null;
  lastName: string | null;
  email: string;
  role: string | null;
  status: string | null;
  attendanceResponse: string | null;
  profilePhotoPath: string | null;
  profilePhotoOriginalPath: string | null;
  /** Bucket-relative path of the cropped avatar. */
  storagePath: string | null;
  /** Bucket-relative path of the original upload when present; otherwise the cropped path. */
  exportStoragePath: string | null;
  photoExportError?: string | null;
}

const MEMBER_PHOTO_ROLES = ["admin", "member", "super_admin"] as const;
const MEMBER_PHOTO_STATUSES = ["active", "inactive"] as const;
const MEMBER_PHOTO_SORT_LOCALE = "en";

interface CampYearEmbed {
  user_id: string;
  year: number;
  attendance_response: string | null;
}

interface ProfilePhotoQueryRow {
  id: string;
  name: string | null;
  first_name: string | null;
  last_name: string | null;
  email: string;
  role: string | null;
  status: string | null;
  profile_photo_path: string | null;
  profile_photo_original_path: string | null;
  member_camp_years?: CampYearEmbed | CampYearEmbed[];
}

const CSV_UTF8_BOM = "\uFEFF";
const textEncoder = new TextEncoder();
const MAX_MEMBER_PHOTO_EXPORT_BYTES = 150 * 1024 * 1024;

function csvEscape(value: string | null | undefined): string {
  const safeValue = value ?? "";
  const spreadsheetSafeValue = /^[=+\-@]/.test(safeValue.trimStart())
    ? `'${safeValue}`
    : safeValue;
  if (
    spreadsheetSafeValue.includes(",") || spreadsheetSafeValue.includes('"') ||
    spreadsheetSafeValue.includes("\n") ||
    spreadsheetSafeValue.includes("\r")
  ) {
    return `"${spreadsheetSafeValue.replace(/"/g, '""')}"`;
  }
  return spreadsheetSafeValue;
}

function escapePostgrestQuotedValue(value: string): string {
  return value.replace(/\\/g, "\\\\").replace(/"/g, '\\"');
}

function escapePostgrestIlikePattern(value: string): string {
  return escapePostgrestQuotedValue(value).replace(/%/g, "\\%").replace(
    /_/g,
    "\\_",
  );
}

function getMemberPhotoSearchFilter(value: string): string {
  const escapedQuery = escapePostgrestIlikePattern(value);
  return `name.ilike."%${escapedQuery}%",email.ilike."%${escapedQuery}%"`;
}

export function sanitizePhotoFilenamePart(
  value: string | null | undefined,
): string {
  const sanitized = (value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return sanitized || "member";
}

function normalizePhotoBucketPath(value: string): string | null {
  let decoded: string;
  try {
    decoded = decodeURIComponent(value);
  } catch {
    return null;
  }
  const normalized = decoded.replace(/^\/+/, "");
  const bucketRelativePath = normalized.startsWith("photos/")
    ? normalized.slice("photos/".length).replace(/^\/+/, "")
    : normalized;
  if (bucketRelativePath.split("/").some((segment) => segment === "..")) {
    return null;
  }
  return bucketRelativePath || null;
}

export function getPhotoStoragePath(
  profilePhotoPath: string | null,
): string | null {
  const trimmed = profilePhotoPath?.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    const marker = "/photos/";
    const markerIndex = url.pathname.indexOf(marker);
    if (markerIndex === -1) return null;
    return normalizePhotoBucketPath(
      url.pathname.slice(markerIndex + marker.length),
    );
  } catch {
    return trimmed.includes("://") ? null : normalizePhotoBucketPath(trimmed);
  }
}

export function getPhotoExportFilename(
  member: Pick<MemberPhotoRow, "id" | "name" | "email" | "storagePath" | "exportStoragePath">,
) {
  const sourceName = member.name || member.email || member.id;
  const base = sanitizePhotoFilenamePart(sourceName);
  const sourcePath = member.exportStoragePath ?? member.storagePath;
  const fallbackExtension = sourcePath?.split(".").pop()?.toLowerCase();
  const extension =
    fallbackExtension && /^[a-z0-9]{2,5}$/.test(fallbackExtension)
      ? fallbackExtension
      : "jpg";
  return `${base}-${member.id.slice(0, 8)}.${extension}`;
}

export function buildMemberPhotoManifest(members: MemberPhotoRow[]): string {
  const rows = members.map((member) => {
    const hasPhoto = Boolean(member.exportStoragePath ?? member.storagePath);
    const filename = hasPhoto && !member.photoExportError
      ? getPhotoExportFilename(member)
      : "";
    const missingReason = member.photoExportError ??
      (hasPhoto ? "" : "missing uploaded profile photo");
    return [
      member.id,
      member.name ?? "",
      member.email,
      member.role ?? "",
      member.status ?? "",
      member.attendanceResponse ?? "",
      filename,
      missingReason,
    ]
      .map(csvEscape)
      .join(",");
  });

  return `${CSV_UTF8_BOM}member_id,name,email,role,status,attendance_response,photo_filename,missing_photo_reason\n${
    rows.join(
      "\n",
    )
  }\n`;
}

function normalizeFilters(
  filters: MemberPhotoFilters,
): Required<Omit<MemberPhotoFilters, "q">> & { q: string } {
  return {
    role: filters.role || "all",
    status: filters.status || "all",
    attending: filters.attending === "all" ? "all" : "true",
    q: filters.q?.trim() || "",
  };
}

export function parseMemberPhotoFilters(
  value: unknown,
): MemberPhotoFilters | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return null;
  }

  const record = value as Record<string, unknown>;
  const filters: MemberPhotoFilters = {};

  if (record.role !== undefined && record.role !== null) {
    if (typeof record.role !== "string") return null;
    filters.role = record.role;
  }
  if (record.status !== undefined && record.status !== null) {
    if (typeof record.status !== "string") return null;
    filters.status = record.status;
  }
  if (record.attending !== undefined && record.attending !== null) {
    if (record.attending !== "true" && record.attending !== "all") return null;
    filters.attending = record.attending;
  }
  if (record.q !== undefined && record.q !== null) {
    if (typeof record.q !== "string") return null;
    filters.q = record.q;
  }

  return filters;
}

export async function listMemberPhotoRows(
  supabase: SupabaseClient,
  filters: MemberPhotoFilters,
): Promise<MemberPhotoRow[]> {
  const currentYear = new Date().getFullYear();
  const normalized = normalizeFilters(filters);
  const useAttendingInnerJoin = normalized.attending === "true";
  const baseSelect =
    "id, name, first_name, last_name, email, role, status, profile_photo_path, profile_photo_original_path";
  const campYearEmbed = "user_id, year, attendance_response";
  const selectForMembers = useAttendingInnerJoin
    ? `${baseSelect}, member_camp_years!inner(${campYearEmbed})`
    : `${baseSelect}, member_camp_years(${campYearEmbed})`;

  const buildQuery = () => {
    let query = supabase
      .from("profiles")
      .select(selectForMembers)
      .neq("is_test_account", true);

    if (normalized.role !== "all") {
      query = query.eq("role", normalized.role);
    } else {
      query = query.in("role", MEMBER_PHOTO_ROLES);
    }

    if (normalized.status !== "all") {
      query = query.eq("status", normalized.status);
    } else {
      query = query.in("status", MEMBER_PHOTO_STATUSES);
    }

    if (useAttendingInnerJoin) {
      query = query.eq("member_camp_years.year", currentYear).eq(
        "member_camp_years.attendance_response",
        "attending",
      );
    }

    if (normalized.q) {
      query = query.or(getMemberPhotoSearchFilter(normalized.q));
    }

    return query;
  };

  const pageSize = 1000;
  const rows: ProfilePhotoQueryRow[] = [];
  let lastId: string | null = null;
  for (;;) {
    let pageQuery = buildQuery().order("id", { ascending: true }).limit(
      pageSize,
    );
    if (lastId) pageQuery = pageQuery.gt("id", lastId);
    const { data, error } = await pageQuery;
    if (error) throw error;
    const pageRows = (data ?? []) as ProfilePhotoQueryRow[];
    rows.push(...pageRows);
    if (pageRows.length < pageSize) break;
    lastId = pageRows[pageRows.length - 1].id;
  }

  const sortedRows = rows
    .slice()
    .sort((a, b) =>
      (a.name ?? "").localeCompare(b.name ?? "", MEMBER_PHOTO_SORT_LOCALE, {
        sensitivity: "base",
      }) || a.id.localeCompare(b.id)
    );

  return sortedRows.map((member) => {
    const campRows = Array.isArray(member.member_camp_years)
      ? member.member_camp_years
      : member.member_camp_years
      ? [member.member_camp_years]
      : [];
    const currentCampYear = campRows.find((row) => row.year === currentYear);

    const storagePath = getPhotoStoragePath(member.profile_photo_path);
    const originalStoragePath = getPhotoStoragePath(member.profile_photo_original_path);
    return {
      id: member.id,
      name: member.name,
      firstName: member.first_name,
      lastName: member.last_name,
      email: member.email,
      role: member.role,
      status: member.status,
      attendanceResponse: currentCampYear?.attendance_response ?? null,
      profilePhotoPath: member.profile_photo_path,
      profilePhotoOriginalPath: member.profile_photo_original_path,
      storagePath,
      exportStoragePath: originalStoragePath ?? storagePath,
    };
  });
}

export async function buildMemberPhotoZip(
  supabase: SupabaseClient,
  members: MemberPhotoRow[],
) {
  const manifestRows: MemberPhotoRow[] = [];
  const files: Array<{ path: string; data: Uint8Array }> = [];
  let photosExported = 0;
  let missingPhotos = 0;
  let failedPhotos = 0;
  let totalPhotoBytes = 0;

  for (const member of members) {
    const preferredPath = member.exportStoragePath ?? member.storagePath;
    if (!preferredPath) {
      manifestRows.push(member);
      missingPhotos++;
      continue;
    }

    // Prefer the original when present; fall back to the cropped path if the
    // original object is missing from storage (e.g., deleted out-of-band).
    // Track which path actually produced the bytes so the export filename's
    // extension matches the file contents.
    let downloadedPath = preferredPath;
    let { data: photo, error } = await supabase.storage.from("photos").download(preferredPath);
    if (
      (error || !photo) &&
      member.storagePath &&
      member.storagePath !== preferredPath
    ) {
      console.error("[photo-export-drain] Original missing, retrying with cropped", {
        memberId: member.id,
        preferredPath,
        fallbackPath: member.storagePath,
        error: error?.message,
      });
      ({ data: photo, error } = await supabase.storage.from("photos").download(member.storagePath));
      downloadedPath = member.storagePath;
    }
    if (error || !photo) {
      console.error("[photo-export-drain] Failed to download photo", {
        memberId: member.id,
        storagePath: preferredPath,
        error: error?.message,
      });
      manifestRows.push({
        ...member,
        photoExportError: "photo download failed",
      });
      failedPhotos++;
      continue;
    }

    totalPhotoBytes += photo.size;
    if (totalPhotoBytes > MAX_MEMBER_PHOTO_EXPORT_BYTES) {
      throw new Error(
        "Photo export is too large. Use filters to export a smaller set of member photos.",
      );
    }

    const memberForFilename = downloadedPath === preferredPath
      ? member
      : { ...member, exportStoragePath: downloadedPath };
    const filename = getPhotoExportFilename(memberForFilename);
    files.push({
      path: `photos/${filename}`,
      data: new Uint8Array(await photo.arrayBuffer()),
    });
    manifestRows.push(memberForFilename);
    photosExported++;
  }

  files.push({
    path: "manifest.csv",
    data: textEncoder.encode(buildMemberPhotoManifest(manifestRows)),
  });

  return {
    zipBytes: createStoredZip(files),
    photosExported,
    missingPhotos,
    failedPhotos,
  };
}
