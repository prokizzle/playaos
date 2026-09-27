import type { DbSchema } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import {
  createSignedUploadUrl,
  deleteFile,
  extractStorageKey,
  getPublicUrl,
} from "@playa-os/portal-infra/storage/client";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

import { randomUUID } from "node:crypto";

type Db = PostgresJsDatabase<DbSchema>;

const BUCKET = "photos";
const MIME_TO_EXT: Record<string, string> = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

type ErrorCode = "validation" | "not_found" | "internal";

/**
 * A key is owned by the member when it lives in their own storage folder (or,
 * for photos written before this layout, is the legacy `${profileId}.<ext>`
 * key) and ends in a known image extension.
 */
function ownsPhotoKey(profileId: string, key: string): boolean {
  const folderPrefix = `${profileId}/`;
  const legacyPrefix = `${profileId}.`;
  let rest: string;
  if (key.startsWith(folderPrefix)) rest = key.slice(folderPrefix.length);
  else if (key.startsWith(legacyPrefix)) rest = key.slice(legacyPrefix.length);
  else return false;
  if (rest.includes("/")) return false;
  const dot = key.lastIndexOf(".");
  const ext = dot === -1 ? "" : key.slice(dot + 1).toLowerCase();
  return Object.values(MIME_TO_EXT).includes(ext);
}

function keyFor(profileId: string, contentType: string): string | null {
  const ext = MIME_TO_EXT[contentType];
  // Unique name per upload so a concurrent/retried PUT can never rewrite an
  // object a committed profile path still points at.
  return ext ? `${profileId}/${randomUUID()}.${ext}` : null;
}

/**
 * Presigned upload URL for a member's profile photo (PLA-1263, gap G7). The
 * client PUTs the bytes to the URL, then calls `setProfilePhoto` with the key.
 * Presigning keeps the 5 MiB photo out of the API's 256 KB body limit.
 */
export async function createProfilePhotoUploadUrl(input: {
  profileId: string;
  contentType: string;
}): Promise<
  | { ok: true; value: { uploadUrl: string; path: string; token: string; key: string } }
  | { ok: false; code: ErrorCode; error: string }
> {
  const key = keyFor(input.profileId, input.contentType);
  if (!key) return { ok: false, code: "validation", error: "Allowed types: JPEG, PNG, WebP" };
  try {
    // `upsert` so a retried PUT to the same signed key overwrites cleanly.
    const signed = await createSignedUploadUrl(BUCKET, key, { upsert: true });
    return { ok: true, value: { uploadUrl: signed.signedUrl, path: signed.path, token: signed.token, key } };
  } catch (err) {
    logError(err, { action: "members/profile-photo-upload-url", extra: { profileId: input.profileId } });
    return { ok: false, code: "internal", error: "Failed to create upload URL" };
  }
}

/** Best-effort delete of a member-owned object; never throws. */
async function cleanupFile(profileId: string, key: string | null, action: string): Promise<void> {
  if (!key || !ownsPhotoKey(profileId, key)) return;
  await deleteFile(BUCKET, key).catch((err) => {
    logError(err, { action, extra: { key } });
  });
}

/**
 * Point the profile at the just-uploaded photo. The row is locked with
 * `SELECT ... FOR UPDATE` so the read/replace is atomic; the replaced object is
 * removed only after the update commits (a failed commit must not leave the
 * profile pointing at a deleted object). Because uploads use unique keys, no
 * concurrent upload can target the object being cleaned up.
 */
export async function setProfilePhoto(input: {
  db: Db;
  orgId: string;
  profileId: string;
  key: string;
}): Promise<{ ok: true; value: { avatarUrl: string } } | { ok: false; code: ErrorCode; error: string }> {
  const { db, orgId, profileId, key } = input;
  // A client may only point its profile at a key inside its own namespace.
  if (!ownsPhotoKey(profileId, key)) return { ok: false, code: "validation", error: "Invalid photo key" };

  try {
    let replacedKey: string | null = null;
    const result = await db.transaction(async (tx) => {
      const rows = await tx
        .select({ profilePhotoPath: profiles.profilePhotoPath })
        .from(profiles)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
        .for("update")
        .limit(1);
      const current = rows[0];
      if (!current) return { ok: false as const, code: "not_found" as const, error: "Member not found" };

      const avatarUrl = getPublicUrl(BUCKET, key);
      const updated = await tx
        .update(profiles)
        .set({ profilePhotoPath: avatarUrl })
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
        .returning({ id: profiles.id });
      if (!updated[0]) return { ok: false as const, code: "not_found" as const, error: "Member not found" };

      const previous = current.profilePhotoPath ? extractStorageKey(current.profilePhotoPath, BUCKET) : null;
      if (previous && previous !== key) replacedKey = previous;
      return { ok: true as const, value: { avatarUrl } };
    });
    if (!result.ok) return result;
    await cleanupFile(profileId, replacedKey, "members/profile-photo-cleanup");
    return result;
  } catch (err) {
    logError(err, { action: "members/profile-photo-set", extra: { orgId, profileId } });
    return { ok: false, code: "internal", error: "Failed to set profile photo" };
  }
}

/** Remove the member's profile photo (column, then file), under the same row lock. */
export async function deleteProfilePhoto(input: {
  db: Db;
  orgId: string;
  profileId: string;
}): Promise<{ ok: true; value: { success: true } } | { ok: false; code: ErrorCode; error: string }> {
  const { db, orgId, profileId } = input;
  try {
    let removedKey: string | null = null;
    const result = await db.transaction(async (tx) => {
      const rows = await tx
        .select({ profilePhotoPath: profiles.profilePhotoPath })
        .from(profiles)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
        .for("update")
        .limit(1);
      const current = rows[0];
      if (!current) return { ok: false as const, code: "not_found" as const, error: "Member not found" };

      const updated = await tx
        .update(profiles)
        .set({ profilePhotoPath: null })
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
        .returning({ id: profiles.id });
      if (!updated[0]) return { ok: false as const, code: "not_found" as const, error: "Member not found" };

      removedKey = current.profilePhotoPath ? extractStorageKey(current.profilePhotoPath, BUCKET) : null;
      return { ok: true as const, value: { success: true as const } };
    });
    if (!result.ok) return result;
    await cleanupFile(profileId, removedKey, "members/profile-photo-delete");
    return result;
  } catch (err) {
    logError(err, { action: "members/profile-photo-delete", extra: { orgId, profileId } });
    return { ok: false, code: "internal", error: "Failed to delete profile photo" };
  }
}
