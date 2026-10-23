import { z } from "zod";

import { getPlayaosSessionSecret } from "../env";
import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

/**
 * Sealed cookies for PlayaOS sign-in (ADR-102). Both are AES-256-GCM under
 * `PLAYAOS_SESSION_SECRET`, with the cookie's purpose as associated data so a
 * transaction cookie can never be replayed as a session. Anything that fails
 * to decrypt or parse reads as absent: the proxy trusts the role claim inside
 * the access token without verifying its signature, so the cookie itself must
 * be tamper-proof.
 */

export const SESSION_COOKIE_NAME = "playaos_session";
export const TRANSACTION_COOKIE_NAME = "playaos_oauth_tx";
export const TRANSACTION_COOKIE_PATH = "/auth/playaos";
export const TRANSACTION_TTL_SECONDS = 600;

/** Same lifetime `@supabase/ssr` gives the legacy session cookies. */
const SESSION_MAX_AGE_SECONDS = 400 * 24 * 60 * 60;

/** Value length per cookie; leaves room for the name and attributes under the 4 KB limit. */
const CHUNK_SIZE = 3800;

const IV_BYTES = 12;
const TAG_BYTES = 16;

export const SESSION_COOKIE_OPTIONS = { httpOnly: true, secure: true, sameSite: "lax", path: "/" } as const;

export const TRANSACTION_COOKIE_OPTIONS = {
  httpOnly: true,
  secure: true,
  sameSite: "lax",
  path: TRANSACTION_COOKIE_PATH,
  maxAge: TRANSACTION_TTL_SECONDS,
} as const;

const sessionSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1),
  /** Epoch seconds. */
  expiresAt: z.number(),
});

const transactionSchema = z.object({
  state: z.string().min(1),
  codeVerifier: z.string().min(1),
  /** Validated same-origin path, or null for the default destination. */
  next: z.string().nullable(),
  /** Epoch seconds. */
  createdAt: z.number(),
});

export type PlayaosSession = z.infer<typeof sessionSchema>;
export type OAuthTransaction = z.infer<typeof transactionSchema>;

type Purpose = "session" | "transaction";

export interface CookieEntry {
  name: string;
  value: string;
}

/** A cookie to set (`maxAge > 0`) or expire (`maxAge: 0`). */
export interface CookieWrite extends CookieEntry {
  maxAge: number;
}

function key(): Buffer {
  return createHash("sha256").update(getPlayaosSessionSecret()).digest();
}

function seal(purpose: Purpose, payload: unknown): string {
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv("aes-256-gcm", key(), iv);
  cipher.setAAD(Buffer.from(purpose));
  const ciphertext = Buffer.concat([cipher.update(JSON.stringify(payload), "utf8"), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), ciphertext]).toString("base64url");
}

function open(purpose: Purpose, sealed: string | undefined): unknown {
  if (!sealed) return null;
  // Outside the try: a missing secret is a config error and must surface, not read as "signed out".
  const secretKey = key();
  try {
    const raw = Buffer.from(sealed, "base64url");
    if (raw.length <= IV_BYTES + TAG_BYTES) return null;
    const decipher = createDecipheriv("aes-256-gcm", secretKey, raw.subarray(0, IV_BYTES));
    decipher.setAAD(Buffer.from(purpose));
    decipher.setAuthTag(raw.subarray(IV_BYTES, IV_BYTES + TAG_BYTES));
    const plaintext = Buffer.concat([decipher.update(raw.subarray(IV_BYTES + TAG_BYTES)), decipher.final()]);
    return JSON.parse(plaintext.toString("utf8"));
  } catch {
    return null;
  }
}

export function sealTransaction(transaction: OAuthTransaction): string {
  return seal("transaction", transaction);
}

/** Null when absent, tampered, malformed or older than {@link TRANSACTION_TTL_SECONDS}. */
export function openTransaction(sealed: string | undefined): OAuthTransaction | null {
  const parsed = transactionSchema.safeParse(open("transaction", sealed));
  if (!parsed.success) return null;
  const age = Math.floor(Date.now() / 1000) - parsed.data.createdAt;
  return age >= 0 && age <= TRANSACTION_TTL_SECONDS ? parsed.data : null;
}

function isSessionCookieName(name: string): boolean {
  return name === SESSION_COOKIE_NAME || /^playaos_session\.\d+$/.test(name);
}

/**
 * Reassemble and open the session from a request's cookies. A sealed value too
 * large for one cookie is stored as `playaos_session.0`, `.1`, … instead.
 */
export function readSessionCookie(cookies: CookieEntry[]): PlayaosSession | null {
  const byName = new Map(cookies.map((cookie) => [cookie.name, cookie.value]));
  let sealed = byName.get(SESSION_COOKIE_NAME);
  if (sealed === undefined) {
    const parts: string[] = [];
    for (let i = 0; byName.has(`${SESSION_COOKIE_NAME}.${i}`); i++) {
      parts.push(byName.get(`${SESSION_COOKIE_NAME}.${i}`) ?? "");
    }
    sealed = parts.length > 0 ? parts.join("") : undefined;
  }
  const parsed = sessionSchema.safeParse(open("session", sealed));
  return parsed.success ? parsed.data : null;
}

/** Cookies that store `session`, plus expiries for any session cookie in `existing` they replace. */
export function sessionCookieWrites(session: PlayaosSession, existing: CookieEntry[]): CookieWrite[] {
  const sealed = seal("session", session);
  const writes: CookieWrite[] = [];
  if (sealed.length <= CHUNK_SIZE) {
    writes.push({ name: SESSION_COOKIE_NAME, value: sealed, maxAge: SESSION_MAX_AGE_SECONDS });
  } else {
    for (let i = 0; i * CHUNK_SIZE < sealed.length; i++) {
      writes.push({
        name: `${SESSION_COOKIE_NAME}.${i}`,
        value: sealed.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
        maxAge: SESSION_MAX_AGE_SECONDS,
      });
    }
  }
  const written = new Set(writes.map((write) => write.name));
  for (const cookie of existing) {
    if (isSessionCookieName(cookie.name) && !written.has(cookie.name)) {
      writes.push({ name: cookie.name, value: "", maxAge: 0 });
    }
  }
  return writes;
}

/** Expiries for every session cookie in `existing` (logout). */
export function clearSessionCookieWrites(existing: CookieEntry[]): CookieWrite[] {
  return existing
    .filter((cookie) => isSessionCookieName(cookie.name))
    .map((cookie) => ({ name: cookie.name, value: "", maxAge: 0 }));
}
