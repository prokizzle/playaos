import "server-only";

import { dbAdmin } from "@playa-os/db";
import { and, eq, isNull, sql } from "drizzle-orm";
import { pgTable, text, timestamp, uuid } from "drizzle-orm/pg-core";

import { createCipheriv, createDecipheriv, createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";

/**
 * Migration source credentials sealed into a durable, revocable, DB-backed session.
 *
 * PLA-209 replaces the PLA-204 stateless AES-256-GCM blob with a server-side session: the
 * service role key is encrypted at rest (still AES-256-GCM, keyed from
 * `MIGRATION_SESSION_SECRET`) and stored in `migration_sessions`, while the client holds
 * only an opaque HMAC-signed UUID handle. Sessions auto-expire after a configurable TTL
 * and can be revoked mid-wizard.
 *
 * Temporary local table definition — will move to `@playa-os/db/schema` after `pnpm db:pull`.
 */
const migrationSessions = pgTable("migration_sessions", {
  id: uuid("id").defaultRandom().primaryKey(),
  orgId: uuid("org_id").notNull(),
  projectUrl: text("project_url").notNull(),
  encryptedServiceRoleKey: text("encrypted_service_role_key").notNull(),
  createdAt: timestamp("created_at", { withTimezone: true }).defaultNow().notNull(),
  expiresAt: timestamp("expires_at", { withTimezone: true }).notNull(),
  revokedAt: timestamp("revoked_at", { withTimezone: true }),
});

export interface MigrationSessionPayload {
  orgId: string;
  projectUrl: string;
  serviceRoleKey: string;
}

// ---- crypto helpers ----

const ALGORITHM = "aes-256-gcm";
const SESSION_TTL_HOURS = Number(process.env.MIGRATION_SESSION_TTL_HOURS || "2");

function sessionKey(): Buffer {
  const secret = process.env.MIGRATION_SESSION_SECRET;
  if (!secret) throw new Error("MIGRATION_SESSION_SECRET is required");
  return scryptSync(secret, "playaos-migration-session", 32);
}

function encryptServiceRoleKey(plaintext: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, sessionKey(), iv);
  const ciphertext = Buffer.concat([cipher.update(plaintext, "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv.toString("base64url"), ciphertext.toString("base64url"), authTag.toString("base64url")].join(".");
}

function decryptServiceRoleKey(encrypted: string): string | null {
  const key = sessionKey();
  try {
    const parts = encrypted.split(".");
    if (parts.length !== 3) return null;
    const [ivB64, ciphertextB64, authTagB64] = parts;
    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, "base64url"));
    decipher.setAuthTag(Buffer.from(authTagB64, "base64url"));
    const plaintext = Buffer.concat([decipher.update(Buffer.from(ciphertextB64, "base64url")), decipher.final()]);
    return plaintext.toString("utf8");
  } catch {
    return null;
  }
}

/** Sign `sessionId` with HMAC-SHA256 so handles are self-verifying without a DB lookup. */
function signHandle(sessionId: string): string {
  const hmac = createHmac("sha256", sessionKey());
  hmac.update(sessionId);
  const sig = hmac.digest("base64url");
  return `${Buffer.from(sessionId).toString("base64url")}.${sig}`;
}

/**
 * Verify the handle signature and extract the session UUID. Returns the UUID on valid
 * signature, or null if the handle is malformed or the signature doesn't match.
 */
function verifyHandle(handle: string): string | null {
  const dot = handle.lastIndexOf(".");
  if (dot < 0) return null;
  const idB64 = handle.slice(0, dot);
  const sig = handle.slice(dot + 1);
  const expected = createHmac("sha256", sessionKey()).update(Buffer.from(idB64, "base64url")).digest("base64url");
  try {
    if (!timingSafeEqual(Buffer.from(sig), Buffer.from(expected))) return null;
  } catch {
    return null;
  }
  return Buffer.from(idB64, "base64url").toString("utf8");
}

// ---- public API ----

/**
 * Create a durable migration session. Encrypts the service role key at rest, stores a
 * row in `migration_sessions`, and returns an opaque HMAC-signed handle the client
 * can safely hold across wizard steps.
 */
export async function createMigrationSession(
  orgId: string,
  projectUrl: string,
  serviceRoleKey: string,
): Promise<string> {
  const encrypted = encryptServiceRoleKey(serviceRoleKey);
  const ttlSeconds = SESSION_TTL_HOURS * 3600;
  const [row] = await dbAdmin
    .insert(migrationSessions)
    .values({
      orgId,
      projectUrl,
      encryptedServiceRoleKey: encrypted,
      expiresAt: sql`now() + interval '1 second' * ${ttlSeconds}`,
    })
    .returning({ id: migrationSessions.id });
  if (!row) throw new Error("Failed to create migration session");
  return signHandle(row.id);
}

/**
 * Open a migration session from its signed handle. Verifies the HMAC signature,
 * checks the session hasn't expired or been revoked, decrypts the service role key,
 * and returns the payload. Returns null for any validation failure.
 */
export async function openMigrationSession(handle: string): Promise<MigrationSessionPayload | null> {
  const sessionId = verifyHandle(handle);
  if (!sessionId) return null;

  const [row] = await dbAdmin
    .select({
      orgId: migrationSessions.orgId,
      projectUrl: migrationSessions.projectUrl,
      encryptedServiceRoleKey: migrationSessions.encryptedServiceRoleKey,
      expiresAt: migrationSessions.expiresAt,
      revokedAt: migrationSessions.revokedAt,
    })
    .from(migrationSessions)
    .where(and(eq(migrationSessions.id, sessionId), isNull(migrationSessions.revokedAt)));

  if (!row) return null;
  if (new Date(row.expiresAt) < new Date()) return null;

  const serviceRoleKey = decryptServiceRoleKey(row.encryptedServiceRoleKey);
  if (!serviceRoleKey) return null;

  return { orgId: row.orgId, projectUrl: row.projectUrl, serviceRoleKey };
}

/**
 * Revoke a migration session. Sets `revoked_at` so the session can no longer be
 * opened. Idempotent — calling on an already-revoked or non-existent session is a
 * silent no-op (the handle signature still must be valid to prevent guessing).
 */
export async function revokeMigrationSession(handle: string): Promise<void> {
  const sessionId = verifyHandle(handle);
  if (!sessionId) return;

  await dbAdmin
    .update(migrationSessions)
    .set({ revokedAt: sql`now()` })
    .where(and(eq(migrationSessions.id, sessionId), isNull(migrationSessions.revokedAt)));
}
