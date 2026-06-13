import type { DbSchema } from "@playa-os/db/client";
import { profiles } from "@playa-os/db/schema";
import { logError } from "@playa-os/portal-infra/errors/logger";
import { and, eq } from "drizzle-orm";
import type { PostgresJsDatabase } from "drizzle-orm/postgres-js";

type Db = PostgresJsDatabase<DbSchema>;

const MEMBER_SELF_EDITABLE = [
  "bio",
  "playaName",
  "socialMedia",
  "showSocialsInDirectory",
  "phone",
  "emergencyContactName",
  "emergencyContactRelationship",
  "emergencyContactPhone",
  "profilePhotoPath",
  "yearJoined",
] as const;

const MEMBER_SELF_EDITABLE_FIELDS = new Set<string>(MEMBER_SELF_EDITABLE);

function isMemberSelfEditableField(key: string): boolean {
  return MEMBER_SELF_EDITABLE_FIELDS.has(key);
}

export interface MemberSelfUpdatePayload {
  bio?: string | null;
  playaName?: string | null;
  socialMedia?: Record<string, unknown> | null;
  showSocialsInDirectory?: boolean;
  phone?: string | null;
  emergencyContactName?: string | null;
  emergencyContactRelationship?: string | null;
  emergencyContactPhone?: string | null;
  profilePhotoPath?: string | null;
  yearJoined?: number | null;
}

type SelfUpdateResult =
  | { ok: true; value: { profileId: string } }
  | { ok: false; code: "not_found" | "validation" | "internal"; error: string };

export async function updateMemberSelf(input: {
  db: Db;
  orgId: string;
  profileId: string;
  payload: MemberSelfUpdatePayload;
}): Promise<SelfUpdateResult> {
  const { db, orgId, profileId, payload } = input;

  const updates: Partial<typeof profiles.$inferInsert> = {};
  for (const [key, value] of Object.entries(payload)) {
    if (!isMemberSelfEditableField(key)) {
      return { ok: false, code: "validation", error: `Field not allowed: ${key}` };
    }
    (updates as Record<string, unknown>)[key] = value;
  }

  if (Object.keys(updates).length === 0) {
    return { ok: false, code: "validation", error: "At least one field is required" };
  }

  try {
    const updated = await db
      .update(profiles)
      .set(updates)
      .where(and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)))
      .returning({ id: profiles.id });
    const row = updated[0];
    if (!row) return { ok: false, code: "not_found", error: "Member not found" };
    return { ok: true, value: { profileId: row.id } };
  } catch (err) {
    logError(err, { action: "members/self-update", extra: { orgId, profileId } });
    return { ok: false, code: "internal", error: "Failed to update member" };
  }
}
