import type { SupabaseClient } from "@supabase/supabase-js";

import { asOneToManyRows } from "@/lib/api/postgrest-embed-relations";
import { type AttendanceResponse, isValidAttendanceResponse } from "@/lib/contracts/attendance";
import { CSV_UTF8_BOM } from "@/lib/csv/utf8-bom";
import { logError } from "@/lib/errors/logger";
import { buildIlikeOrFilter, MEMBER_SEARCH_COLUMNS } from "@/lib/supabase/search-filter";
import type { Database } from "@/types/database";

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
  attendanceResponse: AttendanceResponse | null;
  profilePhotoPath: string | null;
  profilePhotoOriginalPath: string | null;
  /** Bucket-relative path of the cropped avatar (used for display surfaces). */
  storagePath: string | null;
  /** Bucket-relative path of the original upload when present; otherwise falls back to the cropped path. */
  exportStoragePath: string | null;
  photoExportError?: string | null;
}

type ServiceClient = SupabaseClient<Database>;

const CAMP_YEAR_EMBED = "user_id, year, attendance_response";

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

const CSV_HEADERS = [
  "member_id",
  "name",
  "email",
  "role",
  "status",
  "attendance_response",
  "photo_filename",
  "missing_photo_reason",
] as const;
const MEMBER_PHOTO_ROLES = ["admin", "member", "super_admin"] as const;
const MEMBER_PHOTO_STATUSES = ["active", "inactive"] as const;
const MEMBER_PHOTO_SORT_LOCALE = "en";

const csvEscape = (value: string | null | undefined): string => {
  const safeValue = value ?? "";
  const spreadsheetSafeValue = /^[=+\-@]/.test(safeValue.trimStart()) ? `'${safeValue}` : safeValue;
  if (
    spreadsheetSafeValue.includes(",") ||
    spreadsheetSafeValue.includes('"') ||
    spreadsheetSafeValue.includes("\n") ||
    spreadsheetSafeValue.includes("\r")
  ) {
    return `"${spreadsheetSafeValue.replace(/"/g, '""')}"`;
  }
  return spreadsheetSafeValue;
};

export const getMemberPhotoSearchFilter = (value: string): string => buildIlikeOrFilter(MEMBER_SEARCH_COLUMNS, value);

export const sanitizePhotoFilenamePart = (value: string | null | undefined): string => {
  const sanitized = (value ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  return sanitized || "member";
};

const normalizePhotoBucketPath = (value: string): string | null => {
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
  if (bucketRelativePath.split("/").some((segment) => segment === "..")) return null;
  return bucketRelativePath || null;
};

export const getPhotoStoragePath = (profilePhotoPath: string | null): string | null => {
  const trimmed = profilePhotoPath?.trim();
  if (!trimmed) return null;

  try {
    const url = new URL(trimmed);
    const marker = "/photos/";
    const markerIndex = url.pathname.indexOf(marker);
    if (markerIndex === -1) return null;
    return normalizePhotoBucketPath(url.pathname.slice(markerIndex + marker.length));
  } catch {
    return trimmed.includes("://") ? null : normalizePhotoBucketPath(trimmed);
  }
};

export const getPhotoExportFilename = (
  member: Pick<MemberPhotoRow, "id" | "name" | "email" | "storagePath" | "exportStoragePath">,
) => {
  const sourceName = member.name || member.email || member.id;
  const base = sanitizePhotoFilenamePart(sourceName);
  const sourcePath = member.exportStoragePath ?? member.storagePath;
  const fallbackExtension = sourcePath?.split(".").pop()?.toLowerCase();
  const extension = fallbackExtension && /^[a-z0-9]{2,5}$/.test(fallbackExtension) ? fallbackExtension : "jpg";
  return `${base}-${member.id.slice(0, 8)}.${extension}`;
};

export const buildMemberPhotoManifest = (members: MemberPhotoRow[]): string => {
  const rows = members.map((member) => {
    const hasPhoto = Boolean(member.exportStoragePath ?? member.storagePath);
    const filename = hasPhoto && !member.photoExportError ? getPhotoExportFilename(member) : "";
    const missingReason = member.photoExportError ?? (hasPhoto ? "" : "missing uploaded profile photo");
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

  return `${CSV_UTF8_BOM}${CSV_HEADERS.join(",")}\n${rows.join("\n")}\n`;
};

export async function listMemberPhotoRows(
  supabase: ServiceClient,
  filters: MemberPhotoFilters,
): Promise<MemberPhotoRow[]> {
  const currentYear = new Date().getFullYear();
  const role = filters.role || "all";
  const status = filters.status || "all";
  const attending = filters.attending || "true";
  const searchQuery = filters.q?.trim() || "";
  const useAttendingInnerJoin = attending === "true";

  const baseSelect =
    "id, name, first_name, last_name, email, role, status, profile_photo_path, profile_photo_original_path";
  const selectForMembers = useAttendingInnerJoin
    ? `${baseSelect}, member_camp_years!inner(${CAMP_YEAR_EMBED})`
    : `${baseSelect}, member_camp_years(${CAMP_YEAR_EMBED})`;

  const buildQuery = () => {
    let query = supabase.from("profiles").select(selectForMembers).neq("is_test_account", true);

    if (role !== "all") {
      query = query.eq("role", role);
    } else {
      query = query.in("role", MEMBER_PHOTO_ROLES);
    }

    if (status !== "all") {
      query = query.eq("status", status);
    } else {
      query = query.in("status", MEMBER_PHOTO_STATUSES);
    }

    if (useAttendingInnerJoin) {
      query = query.eq("member_camp_years.year", currentYear).eq("member_camp_years.attendance_response", "attending");
    }

    if (searchQuery) {
      query = query.or(getMemberPhotoSearchFilter(searchQuery));
    }

    return query;
  };

  const pageSize = 1000;
  const rows: ProfilePhotoQueryRow[] = [];
  let lastId: string | null = null;
  for (;;) {
    let pageQuery = buildQuery().order("id", { ascending: true }).limit(pageSize);
    if (lastId) pageQuery = pageQuery.gt("id", lastId);
    const { data, error } = await pageQuery;
    if (error) {
      logError(error, { action: "listMemberPhotoRows" });
      throw error;
    }
    const pageRows = (data ?? []) as ProfilePhotoQueryRow[];
    rows.push(...pageRows);
    if (pageRows.length < pageSize) break;
    lastId = pageRows[pageRows.length - 1].id;
  }

  const sortedRows = rows
    .slice()
    .sort(
      (a, b) =>
        (a.name ?? "").localeCompare(b.name ?? "", MEMBER_PHOTO_SORT_LOCALE, { sensitivity: "base" }) ||
        a.id.localeCompare(b.id),
    );

  return sortedRows.map((member) => {
    const { member_camp_years: campYearRelation, ...profile } = member;
    const campRows = asOneToManyRows<CampYearEmbed>(campYearRelation);
    const currentCampYear = campRows.find((row) => row.year === currentYear);
    const response = currentCampYear?.attendance_response ?? null;

    const storagePath = getPhotoStoragePath(profile.profile_photo_path);
    const originalStoragePath = getPhotoStoragePath(profile.profile_photo_original_path);
    return {
      id: profile.id,
      name: profile.name,
      firstName: profile.first_name,
      lastName: profile.last_name,
      email: profile.email,
      role: profile.role,
      status: profile.status,
      attendanceResponse: response && isValidAttendanceResponse(response) ? response : null,
      profilePhotoPath: profile.profile_photo_path,
      profilePhotoOriginalPath: profile.profile_photo_original_path,
      storagePath,
      exportStoragePath: originalStoragePath ?? storagePath,
    };
  });
}
