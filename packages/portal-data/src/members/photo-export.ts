import { dbAdmin } from "@playa-os/db/client";
import { memberCampYears, memberPhotoExportJobs, profiles } from "@playa-os/db/schema";
import { getSignedDownloadUrl } from "@playa-os/portal-infra/storage/client";
import { enqueue } from "@playa-os/queue";
import { and, desc, eq, ilike, inArray, or, type SQL, sql } from "drizzle-orm";

import { getActiveCampYear } from "../queries/active-year";

/**
 * Admin member-photo ZIP exports (PLA-1217).
 *
 * Resolves the admin's member filter at request time into `profile_ids` on the
 * job row, then enqueues the `photo_export` job whose Edge consumer builds the
 * archive. Reads mirror the admin members list (apps/portal .../members/actions
 * `getProfiles`) so the archive matches what the admin saw.
 */

export const PHOTO_EXPORT_BUCKET = "photo-exports";

export interface MemberPhotoExportFilters {
  role?: string;
  status?: string;
  search?: string;
  attending?: "true" | "all";
  year?: number;
}

function buildProfileConditions(orgId: string, filters: MemberPhotoExportFilters): SQL[] {
  const conditions: SQL[] = [eq(profiles.orgId, orgId), eq(profiles.isTestAccount, false)];
  if (filters.attending === "true")
    conditions.push(
      sql`exists (select 1 from ${memberCampYears} where ${memberCampYears.orgId} = ${orgId} and ${memberCampYears.userId} = ${profiles.id} and ${memberCampYears.year} = ${filters.year} and ${memberCampYears.attendanceResponse} = 'attending')`,
    );

  if (!filters.role || filters.role === "all") {
    conditions.push(inArray(profiles.role, ["super_admin", "admin", "member"]));
  } else {
    conditions.push(eq(profiles.role, filters.role));
  }

  if (!filters.status || filters.status === "all") {
    conditions.push(inArray(profiles.status, ["active", "approved", "inactive"]));
  } else if (filters.status === "active") {
    // "approved" is a legacy status the UI shows as active.
    conditions.push(inArray(profiles.status, ["active", "approved"]));
  } else {
    conditions.push(eq(profiles.status, filters.status));
  }

  if (filters.search) {
    const value = filters.search.trim().replace(/[\\%_]/g, "\\$&");
    const search = or(
      ilike(profiles.name, `%${value}%`),
      ilike(profiles.email, `%${value}%`),
      ilike(profiles.firstName, `%${value}%`),
      ilike(profiles.lastName, `%${value}%`),
    );
    if (search) conditions.push(search);
  }

  return conditions;
}

export interface MemberPhotoExportJob {
  id: string;
  fileName: string;
  totalMembers: number;
  status: string;
}

/** Resolve the filter to profile ids, create the job row, and enqueue the build. */
export async function createMemberPhotoExportJob(input: {
  orgId: string;
  profileId: string | null;
  filters: MemberPhotoExportFilters;
}): Promise<MemberPhotoExportJob> {
  const filters = { ...input.filters, year: input.filters.year ?? (await getActiveCampYear(input.orgId)) };
  const ids = await dbAdmin
    .select({ id: profiles.id })
    .from(profiles)
    .where(and(...buildProfileConditions(input.orgId, filters)));

  const fileName = `member-photos-${new Date().toISOString().slice(0, 10)}.zip`;
  const [job] = await dbAdmin
    .insert(memberPhotoExportJobs)
    .values({
      orgId: input.orgId,
      requestedByProfileId: input.profileId,
      filters,
      profileIds: ids.map((row) => row.id),
      totalMembers: ids.length,
      fileName,
    })
    .returning({ id: memberPhotoExportJobs.id, fileName: memberPhotoExportJobs.fileName });

  await enqueue("photo_export", { type: "photo_export", jobId: job.id, orgId: input.orgId, retryCount: 0 });

  return { id: job.id, fileName: job.fileName, totalMembers: ids.length, status: "queued" };
}

export async function listMemberPhotoExportJobs(orgId: string, limit = 20, profileId?: string) {
  return dbAdmin
    .select()
    .from(memberPhotoExportJobs)
    .where(
      and(
        eq(memberPhotoExportJobs.orgId, orgId),
        profileId ? eq(memberPhotoExportJobs.requestedByProfileId, profileId) : undefined,
      ),
    )
    .orderBy(desc(memberPhotoExportJobs.createdAt))
    .limit(limit);
}

export async function getMemberPhotoExportJob(orgId: string, jobId: string, profileId?: string) {
  return dbAdmin.query.memberPhotoExportJobs.findFirst({
    where: and(
      eq(memberPhotoExportJobs.id, jobId),
      eq(memberPhotoExportJobs.orgId, orgId),
      profileId ? eq(memberPhotoExportJobs.requestedByProfileId, profileId) : undefined,
    ),
  });
}

/** Signed download URL for a completed export, or null when not ready. */
export async function getMemberPhotoExportDownloadUrl(
  orgId: string,
  jobId: string,
  profileId?: string,
): Promise<string | null> {
  const job = await getMemberPhotoExportJob(orgId, jobId, profileId);
  if (!job) return null;
  if (job.status !== "completed" || !job.storagePath) return null;
  return getSignedDownloadUrl(PHOTO_EXPORT_BUCKET, job.storagePath, 3600);
}
