// Sealed cookies for the member session and the in-flight OAuth transaction. Both are encrypted JWTs
// (A256GCM, key derived from SESSION_SECRET), so the browser holds tokens it cannot read or forge.
// Cookie writes are returned as data, so route handlers and middleware apply them the same way.
import { EncryptJWT, jwtDecrypt } from "jose";
import { z } from "zod";

import type { TokenSet } from "./oauth";

export const SESSION_COOKIE = "camp_session";
export const TRANSACTION_COOKIE = "camp_oauth_transaction";
export const TRANSACTION_PATH = "/auth";
export const TRANSACTION_MAX_AGE = 600;
const SESSION_MAX_AGE = 30 * 86_400;
// Browsers cap a cookie near 4 KB; a long token set is split across numbered cookies.
const CHUNK_SIZE = 3500;
const ISSUER = "camp-site-template";

export const cookieOptions = {
  httpOnly: true,
  secure: process.env.NODE_ENV === "production",
  sameSite: "lax",
  path: "/",
} as const;

export interface CookieEntry {
  name: string;
  value: string;
}
export interface CookieWrite extends CookieEntry {
  maxAge: number;
}

const tokenSetSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1).optional(),
  expiresAt: z.iso.datetime(),
});
const transactionSchema = z.object({
  state: z.string().min(1),
  codeVerifier: z.string().min(1),
  returnTo: z.string(),
  createdAt: z.number().finite(),
});
export type OAuthTransaction = z.infer<typeof transactionSchema>;

type Purpose = "session" | "transaction";

async function key(secret: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)));
}

async function seal(secret: string, purpose: Purpose, data: unknown): Promise<string> {
  return new EncryptJWT({ data })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuer(ISSUER)
    .setAudience(purpose)
    .setIssuedAt()
    .setExpirationTime(`${purpose === "session" ? SESSION_MAX_AGE : TRANSACTION_MAX_AGE}s`)
    .encrypt(await key(secret));
}

async function open(secret: string, purpose: Purpose, value: string | undefined): Promise<unknown> {
  if (!value) return null;
  const decryptionKey = await key(secret);
  try {
    const { payload } = await jwtDecrypt(value, decryptionKey, {
      issuer: ISSUER,
      audience: purpose,
      keyManagementAlgorithms: ["dir"],
      contentEncryptionAlgorithms: ["A256GCM"],
    });
    return payload.data;
  } catch {
    // Tampered, expired or sealed with another secret: treat as no cookie.
    return null;
  }
}

export function sealTransaction(secret: string, transaction: OAuthTransaction): Promise<string> {
  return seal(secret, "transaction", transactionSchema.parse(transaction));
}

export async function readTransaction(
  secret: string,
  value: string | undefined,
  now = Date.now(),
): Promise<OAuthTransaction | null> {
  const parsed = transactionSchema.safeParse(await open(secret, "transaction", value));
  if (!parsed.success) return null;
  const age = now - parsed.data.createdAt;
  return age >= 0 && age <= TRANSACTION_MAX_AGE * 1000 ? parsed.data : null;
}

const isSessionCookie = (name: string) => name === SESSION_COOKIE || /^camp_session\.\d+$/.test(name);

export async function readSession(secret: string, entries: CookieEntry[]): Promise<TokenSet | null> {
  const values = new Map(entries.map((cookie) => [cookie.name, cookie.value]));
  let value = values.get(SESSION_COOKIE);
  if (value === undefined) {
    const chunks: string[] = [];
    for (let index = 0; values.has(`${SESSION_COOKIE}.${index}`); index++) {
      chunks.push(values.get(`${SESSION_COOKIE}.${index}`) ?? "");
    }
    value = chunks.length > 0 ? chunks.join("") : undefined;
  }
  const parsed = tokenSetSchema.safeParse(await open(secret, "session", value));
  return parsed.success ? parsed.data : null;
}

/** Writes that store `tokens`, replacing (and clearing any leftover chunks of) the current session. */
export async function sessionWrites(secret: string, tokens: TokenSet, existing: CookieEntry[]): Promise<CookieWrite[]> {
  const value = await seal(secret, "session", tokenSetSchema.parse(tokens));
  const writes: CookieWrite[] = [];
  if (value.length <= CHUNK_SIZE) {
    writes.push({ name: SESSION_COOKIE, value, maxAge: SESSION_MAX_AGE });
  } else {
    for (let index = 0; index * CHUNK_SIZE < value.length; index++) {
      writes.push({
        name: `${SESSION_COOKIE}.${index}`,
        value: value.slice(index * CHUNK_SIZE, (index + 1) * CHUNK_SIZE),
        maxAge: SESSION_MAX_AGE,
      });
    }
  }
  const written = new Set(writes.map((cookie) => cookie.name));
  return [...writes, ...clearSessionWrites(existing).filter((cookie) => !written.has(cookie.name))];
}

export function clearSessionWrites(existing: CookieEntry[]): CookieWrite[] {
  return existing.filter((cookie) => isSessionCookie(cookie.name)).map(({ name }) => ({ name, value: "", maxAge: 0 }));
}
