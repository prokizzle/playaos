import { createCipheriv, createDecipheriv, randomBytes, scryptSync } from "node:crypto";

/**
 * Migration source credentials sealed into an opaque session handle. The service
 * role key is highly sensitive, so the handle is AES-256-GCM **encrypted** (not
 * just signed like {@link signOrgGoogleState}) — the client holds the handle in
 * wizard state and can never read the key back out of it.
 *
 * This is the minimal in-PR session for step 1 (PLA-204). PLA-209 replaces it
 * with the durable, signed/TTL'd session module shared across all migration steps.
 */
export interface MigrationSessionPayload {
  orgId: string;
  projectUrl: string;
  serviceRoleKey: string;
}

interface SealedPayload extends MigrationSessionPayload {
  /** Issued-at, for freshness — handles older than the max age are rejected. */
  iat: number;
}

const ALGORITHM = "aes-256-gcm";
/** Reject handles older than this to limit how long a leaked handle stays usable. */
const SESSION_MAX_AGE_MS = 30 * 60 * 1000;

function sessionKey(): Buffer {
  const secret = process.env.MIGRATION_SESSION_SECRET;
  if (!secret) throw new Error("MIGRATION_SESSION_SECRET is required");
  // Derive a fixed 32-byte key deterministically from the configured secret.
  return scryptSync(secret, "playaos-migration-session", 32);
}

/** Encrypt source credentials into an opaque `iv.ciphertext.tag` handle. */
export function sealMigrationSession(payload: MigrationSessionPayload): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv(ALGORITHM, sessionKey(), iv);
  const sealed: SealedPayload = { ...payload, iat: Date.now() };
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(sealed), "utf8"), cipher.final()]);
  const authTag = cipher.getAuthTag();
  return [iv.toString("base64url"), ciphertext.toString("base64url"), authTag.toString("base64url")].join(".");
}

/** Decrypt + validate a handle. Null if tampered, malformed, or expired. */
export function openMigrationSession(token: string): MigrationSessionPayload | null {
  // Resolve the key outside the try so a missing-secret misconfiguration throws loudly
  // (matching seal) instead of being swallowed as an "invalid handle".
  const key = sessionKey();
  try {
    const parts = token.split(".");
    if (parts.length !== 3) return null;
    const [ivB64, ciphertextB64, authTagB64] = parts;

    const decipher = createDecipheriv(ALGORITHM, key, Buffer.from(ivB64, "base64url"));
    decipher.setAuthTag(Buffer.from(authTagB64, "base64url"));
    // `final()` throws if the auth tag fails — i.e. the handle was tampered with.
    const plaintext = Buffer.concat([decipher.update(Buffer.from(ciphertextB64, "base64url")), decipher.final()]);

    const parsed: unknown = JSON.parse(plaintext.toString("utf8"));
    if (
      typeof parsed !== "object" ||
      parsed === null ||
      typeof (parsed as SealedPayload).orgId !== "string" ||
      typeof (parsed as SealedPayload).projectUrl !== "string" ||
      typeof (parsed as SealedPayload).serviceRoleKey !== "string" ||
      typeof (parsed as SealedPayload).iat !== "number"
    ) {
      return null;
    }
    const { orgId, projectUrl, serviceRoleKey, iat } = parsed as SealedPayload;
    if (Date.now() - iat > SESSION_MAX_AGE_MS) return null;
    return { orgId, projectUrl, serviceRoleKey };
  } catch {
    return null;
  }
}
