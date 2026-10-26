import type { DbSchema } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import {
  createSignedUploadUrl,
  deleteFile,
  extractStorageKey,
  getPublicUrl,
  getSignedDownloadUrl,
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

class PhotoValidationError extends Error {}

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

function keyFor(profileId: string, contentType: string, kind?: "avatar" | "original"): string | null {
  const ext = MIME_TO_EXT[contentType];
  // Unique name per upload so a concurrent/retried PUT can never rewrite an
  // object a committed profile path still points at.
  return ext ? `${profileId}/${kind === "original" ? "original-" : ""}${randomUUID()}.${ext}` : null;
}

/**
 * Presigned upload URL for a member's profile photo (PLA-1263, gap G7). The
 * client PUTs the bytes to the URL, then calls `setProfilePhoto` with the key.
 * Presigning keeps the 5 MiB photo out of the API's 256 KB body limit.
 */
export async function createProfilePhotoUploadUrl(input: {
  profileId: string;
  contentType: string;
  kind?: "avatar" | "original";
}): Promise<
  | { ok: true; value: { uploadUrl: string; path: string; token: string; key: string } }
  | { ok: false; code: ErrorCode; error: string }
> {
  const key = keyFor(input.profileId, input.contentType, input.kind);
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
  key?: string;
  originalKey?: string | null;
}): Promise<
  { ok: true; value: { avatarUrl: string; originalUrl: string | null } } | { ok: false; code: ErrorCode; error: string }
> {
  const { db, orgId, profileId, key } = input;
  // A client may only point its profile at a key inside its own namespace.
  if ((key !== undefined && !ownsPhotoKey(profileId, key)) || (key === undefined && !input.originalKey))
    return { ok: false, code: "validation", error: "Invalid photo key" };

  if (input.originalKey && !ownsPhotoKey(profileId, input.originalKey))
    return { ok: false, code: "validation", error: "Invalid original photo key" };
  try {
    if (key !== undefined) await verifyUploadedPhoto(key, 5 * 1024 * 1024);
    if (input.originalKey) await verifyUploadedPhoto(input.originalKey, 15 * 1024 * 1024);
    let replacedOriginalKey: string | null = null;
    let replacedKey: string | null = null;
    const result = await db.transaction(async (tx) => {
      const rows = await tx
        .select({
          profilePhotoPath: profiles.profilePhotoPath,
          profilePhotoOriginalPath: profiles.profilePhotoOriginalPath,
        })
        .from(profiles)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
        .for("update")
        .limit(1);
      const current = rows[0];
      if (!current) return { ok: false as const, code: "not_found" as const, error: "Member not found" };

      // Original-only uploads preserve the avatar read under the row lock, including concurrent replacements.
      const avatarUrl = key === undefined ? current.profilePhotoPath : getPublicUrl(BUCKET, key);
      if (!avatarUrl) return { ok: false as const, code: "validation" as const, error: "Upload a profile photo first" };
      const originalUrl =
        input.originalKey === undefined
          ? (current.profilePhotoOriginalPath ?? null)
          : input.originalKey
            ? getPublicUrl(BUCKET, input.originalKey)
            : null;
      const updated = await tx
        .update(profiles)
        .set({
          ...(key !== undefined ? { profilePhotoPath: avatarUrl } : {}),
          ...(input.originalKey !== undefined ? { profilePhotoOriginalPath: originalUrl } : {}),
        })
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
        .returning({ id: profiles.id });
      if (!updated[0]) return { ok: false as const, code: "not_found" as const, error: "Member not found" };

      const previous = current.profilePhotoPath ? extractStorageKey(current.profilePhotoPath, BUCKET) : null;
      const previousOriginal = current.profilePhotoOriginalPath
        ? extractStorageKey(current.profilePhotoOriginalPath, BUCKET)
        : null;
      const currentAvatarKey = key === undefined ? previous : key;
      const currentOriginalKey = input.originalKey === undefined ? previousOriginal : input.originalKey;
      if (key !== undefined && previous && previous !== currentAvatarKey && previous !== currentOriginalKey)
        replacedKey = previous;
      if (
        input.originalKey !== undefined &&
        previousOriginal &&
        previousOriginal !== currentOriginalKey &&
        previousOriginal !== currentAvatarKey
      )
        replacedOriginalKey = previousOriginal;
      return { ok: true as const, value: { avatarUrl, originalUrl } };
    });
    if (!result.ok) return result;
    await cleanupFile(profileId, replacedKey, "members/profile-photo-cleanup");
    await cleanupFile(profileId, replacedOriginalKey, "members/profile-photo-original-cleanup");
    return result;
  } catch (err) {
    logError(err, { action: "members/profile-photo-set", extra: { orgId, profileId } });
    if (err instanceof PhotoValidationError) return { ok: false, code: "validation", error: err.message };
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
    let removedOriginalKey: string | null = null;
    const result = await db.transaction(async (tx) => {
      const rows = await tx
        .select({
          profilePhotoPath: profiles.profilePhotoPath,
          profilePhotoOriginalPath: profiles.profilePhotoOriginalPath,
        })
        .from(profiles)
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
        .for("update")
        .limit(1);
      const current = rows[0];
      if (!current) return { ok: false as const, code: "not_found" as const, error: "Member not found" };

      const updated = await tx
        .update(profiles)
        .set({ profilePhotoPath: null, profilePhotoOriginalPath: null })
        .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
        .returning({ id: profiles.id });
      if (!updated[0]) return { ok: false as const, code: "not_found" as const, error: "Member not found" };

      removedOriginalKey = current.profilePhotoOriginalPath
        ? extractStorageKey(current.profilePhotoOriginalPath, BUCKET)
        : null;
      removedKey = current.profilePhotoPath ? extractStorageKey(current.profilePhotoPath, BUCKET) : null;
      return { ok: true as const, value: { success: true as const } };
    });
    if (!result.ok) return result;
    await cleanupFile(profileId, removedKey, "members/profile-photo-delete");
    if (removedOriginalKey !== removedKey)
      await cleanupFile(profileId, removedOriginalKey, "members/profile-photo-original-delete");
    return result;
  } catch (err) {
    logError(err, { action: "members/profile-photo-delete", extra: { orgId, profileId } });
    return { ok: false, code: "internal", error: "Failed to delete profile photo" };
  }
}

/** Verify storage metadata before committing pointers; signed URLs never come from caller input. */
async function verifyUploadedPhoto(key: string, maxBytes: number) {
  const url = await getSignedDownloadUrl(BUCKET, key, 60);
  const response = await fetch(url, { method: "HEAD", signal: AbortSignal.timeout(10000) });
  const size = Number(response.headers.get("content-length"));
  const contentType = response.headers.get("content-type")?.split(";")[0];
  if (
    !response.ok ||
    !contentType ||
    !MIME_TO_EXT[contentType] ||
    !Number.isFinite(size) ||
    size <= 0 ||
    size > maxBytes
  ) {
    throw new PhotoValidationError("Uploaded photo has invalid type or size");
  }
}

/** A stored photo may be downloaded only after the caller authorizes the org-owned profile. */
export async function getProfilePhotoDownloadUrl(input: {
  db: Db;
  orgId: string;
  profileId: string;
  original?: boolean;
  /** Preserve admin fallback by default; self recropping requires the original. */
  fallbackToAvatar?: boolean;
}) {
  const profile = await input.db.query.profiles.findFirst({
    where: and(eq(profiles.id, input.profileId), eq(profiles.orgId, input.orgId)),
    columns: { profilePhotoPath: true, profilePhotoOriginalPath: true, name: true },
  });
  const path =
    input.original === false
      ? profile?.profilePhotoPath
      : profile?.profilePhotoOriginalPath || (input.fallbackToAvatar === false ? null : profile?.profilePhotoPath);
  const key = path ? (extractStorageKey(path, BUCKET) ?? path) : null;
  if (!profile || !key || !ownsPhotoKey(input.profileId, key))
    return { ok: false as const, code: "not_found" as const, error: "Photo not found" };
  return {
    ok: true as const,
    value: {
      url: await getSignedDownloadUrl(BUCKET, key, 300),
      fileName: `${(profile.name || "Member").replace(/[^a-zA-Z0-9 _-]/g, "").trim() || "Member"}.${key.split(".").pop()}`,
    },
  };
}
