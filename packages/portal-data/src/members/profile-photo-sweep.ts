import { dbAdmin } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { logWarning } from "@playa-os/portal-infra/errors/logger";
import { deleteFile, extractStorageKey, listFiles, type StorageListEntry } from "@playa-os/portal-infra/storage/client";
import { isNotNull, or } from "drizzle-orm";

/**
 * Sweep orphaned profile-photo objects (PLA-1277, follow-up to PLA-1263).
 *
 * Uploads land at unique `{profileId}/{uuid}.{ext}` keys, so the only cleanup
 * on the happy path is the immediately-replaced key. An upload that is never
 * followed by a successful `setProfilePhoto` (abandoned presigned PUT, client
 * crash, DB failure) leaves an object no `profiles.profile_photo_path` points
 * at. This deletes those, keeping the bucket bounded.
 *
 * Runs on the ADR-089 Node path because deleting an object needs the Storage
 * API — removing a `storage.objects` row alone would orphan the blob.
 */

const BUCKET = "photos";
const PAGE_SIZE = 1000;
const IMAGE_EXTS = new Set(["jpg", "jpeg", "png", "webp"]);

/**
 * Only delete objects that have been sitting for a while. A pre-signed PUT can
 * complete after the referenced-key snapshot but before `setProfilePhoto`
 * commits it, so a fresh object is not yet an orphan. Unknown-age entries are
 * left alone too — never delete what we cannot date.
 */
const GRACE_MS = 24 * 60 * 60 * 1000;

export interface ProfilePhotoSweepStats {
  scanned: number;
  deleted: number;
  failed: number;
  truncated: boolean;
  deadlineHit: boolean;
}

const pastDeadline = (deadlineAt: number | undefined): boolean =>
  typeof deadlineAt === "number" && Date.now() >= deadlineAt;

/** Only image objects in the profile-photo layout are eligible. */
function isSweepable(key: string): boolean {
  const dot = key.lastIndexOf(".");
  if (dot === -1) return false;
  if (!IMAGE_EXTS.has(key.slice(dot + 1).toLowerCase())) return false;
  const parts = key.split("/");
  // Legacy `${profileId}.<ext>` at the bucket root, or `{profileId}/<name>.<ext>`.
  return parts.length === 1 || (parts.length === 2 && parts[0].length > 0 && parts[1].length > 0);
}

/** List every entry under a prefix, paginating past the Storage page size. */
async function listAll(prefix: string): Promise<StorageListEntry[]> {
  const all: StorageListEntry[] = [];
  let offset = 0;
  for (;;) {
    const page = await listFiles(BUCKET, prefix, { limit: PAGE_SIZE, offset });
    all.push(...page);
    if (page.length < PAGE_SIZE) return all;
    offset += PAGE_SIZE;
  }
}

export async function runProfilePhotoSweep(opts: { deadlineAt?: number } = {}): Promise<ProfilePhotoSweepStats> {
  const stats: ProfilePhotoSweepStats = {
    scanned: 0,
    deleted: 0,
    failed: 0,
    truncated: false,
    deadlineHit: false,
  };

  // Every key a profile currently points at, across all orgs (the bucket is global).
  const rows = await dbAdmin
    .select({ path: profiles.profilePhotoPath, originalPath: profiles.profilePhotoOriginalPath })
    .from(profiles)
    .where(or(isNotNull(profiles.profilePhotoPath), isNotNull(profiles.profilePhotoOriginalPath)));
  const referenced = new Set<string>();
  for (const row of rows) {
    for (const path of [row.path, row.originalPath]) {
      if (!path) continue;
      const key = extractStorageKey(path, BUCKET);
      if (key) referenced.add(key);
    }
  }

  const now = Date.now();
  const deleteIfOrphan = async (key: string, updatedAt: string | null) => {
    stats.scanned++;
    if (!isSweepable(key) || referenced.has(key)) return;
    // In-flight uploads (or unknown age) are not orphans yet.
    const writtenAt = updatedAt ? Date.parse(updatedAt) : Number.NaN;
    if (!Number.isFinite(writtenAt) || now - writtenAt < GRACE_MS) return;
    try {
      await deleteFile(BUCKET, key);
      stats.deleted++;
    } catch (err) {
      stats.failed++;
      logWarning(`Failed to delete orphaned profile photo ${key}`, {
        action: "profile-photo-sweep",
        extra: { key, error: err instanceof Error ? err.message : "unknown" },
      });
    }
  };

  // Root holds legacy `${profileId}.<ext>` files and one folder per profile.
  const root = await listAll("");
  for (const entry of root) {
    if (pastDeadline(opts.deadlineAt)) {
      stats.deadlineHit = true;
      stats.truncated = true;
      return stats;
    }
    if (entry.id !== null) {
      await deleteIfOrphan(entry.name, entry.updatedAt);
      continue;
    }
    const objects = await listAll(entry.name);
    for (const object of objects) {
      if (pastDeadline(opts.deadlineAt)) {
        stats.deadlineHit = true;
        stats.truncated = true;
        return stats;
      }
      await deleteIfOrphan(`${entry.name}/${object.name}`, object.updatedAt);
    }
  }

  return stats;
}
