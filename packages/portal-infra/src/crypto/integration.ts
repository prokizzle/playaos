import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

const ALGORITHM = "aes-256-gcm";
const IV_LENGTH = 16;
const TAG_LENGTH = 16;
const KEY_LENGTH = 32; // AES-256 requires a 32-byte (256-bit) key

/**
 * Resolve the integration encryption key as a 32-byte Buffer.
 *
 * Preferred encoding: base64-encoded 32-byte key (standard symmetric-key handling).
 * Legacy fallback: 32+ byte ASCII string (preserves rotation-free deploys for
 * installs that haven't migrated). Truncating a UTF-8 string with `subarray(0,32)`
 * is unsafe for multibyte chars and silently accepts shorter-than-required keys —
 * we now reject short ASCII keys with an explicit error instead.
 */
function getKey(): Buffer {
  const key = process.env.INTEGRATION_ENCRYPTION_KEY;
  if (!key) throw new Error("INTEGRATION_ENCRYPTION_KEY is not set");

  const decoded = Buffer.from(key, "base64");
  if (decoded.length === KEY_LENGTH) return decoded;

  const utf8 = Buffer.from(key, "utf-8");
  if (utf8.length < KEY_LENGTH) {
    throw new Error(
      `INTEGRATION_ENCRYPTION_KEY must be a base64-encoded 32-byte key or a 32+ byte ASCII string (got ${utf8.length} bytes)`,
    );
  }
  return utf8.subarray(0, KEY_LENGTH);
}

export function encryptCredentials(data: Record<string, unknown>): string {
  const iv = randomBytes(IV_LENGTH);
  const cipher = createCipheriv(ALGORITHM, getKey(), iv);
  const plaintext = JSON.stringify(data);
  const encrypted = Buffer.concat([cipher.update(plaintext, "utf-8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return Buffer.concat([iv, tag, encrypted]).toString("base64");
}

export function decryptCredentials(encoded: string): Record<string, unknown> {
  const buf = Buffer.from(encoded, "base64");
  const iv = buf.subarray(0, IV_LENGTH);
  const tag = buf.subarray(IV_LENGTH, IV_LENGTH + TAG_LENGTH);
  const ciphertext = buf.subarray(IV_LENGTH + TAG_LENGTH);
  const decipher = createDecipheriv(ALGORITHM, getKey(), iv);
  decipher.setAuthTag(tag);
  const decrypted = Buffer.concat([decipher.update(ciphertext), decipher.final()]);
  return JSON.parse(decrypted.toString("utf-8"));
}
