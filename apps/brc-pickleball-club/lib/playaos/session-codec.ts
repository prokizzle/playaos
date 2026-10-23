import { EncryptJWT, jwtDecrypt } from "jose";
import { z } from "zod";
import type { SessionPayload } from "./oauth";

export const SESSION_COOKIE = "playaos_session";
export const TRANSACTION_COOKIE = "brc_oauth_transaction";
export const TRANSACTION_PATH = "/auth";
export const TRANSACTION_MAX_AGE = 600;
const SESSION_MAX_AGE = 30 * 86400;
const CHUNK_SIZE = 3500;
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
const sessionSchema = z.object({
  accessToken: z.string().min(1),
  refreshToken: z.string().min(1).optional(),
  expiresAt: z.iso.datetime(),
});
const transactionSchema = z.object({
  state: z.string().min(1),
  codeVerifier: z.string().min(1),
  next: z.string(),
  createdAt: z.number().finite(),
});
export type OAuthTransaction = z.infer<typeof transactionSchema>;

type Purpose = "session" | "transaction";
async function key(): Promise<Uint8Array> {
  const secret = process.env.PLAYAOS_SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("PLAYAOS_SESSION_SECRET must contain at least 32 characters");
  return new Uint8Array(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(secret)));
}
async function seal(purpose: Purpose, data: unknown): Promise<string> {
  return new EncryptJWT({ data })
    .setProtectedHeader({ alg: "dir", enc: "A256GCM" })
    .setIssuer("brc-portal")
    .setAudience(purpose)
    .setIssuedAt()
    .setExpirationTime(`${purpose === "session" ? SESSION_MAX_AGE : TRANSACTION_MAX_AGE}s`)
    .encrypt(await key());
}
async function open(purpose: Purpose, value: string | undefined): Promise<unknown> {
  if (!value) return null;
  const secret = await key(); // configuration errors must not look like an absent session
  try {
    const { payload } = await jwtDecrypt(value, secret, {
      issuer: "brc-portal",
      audience: purpose,
      keyManagementAlgorithms: ["dir"],
      contentEncryptionAlgorithms: ["A256GCM"],
    });
    return payload.data;
  } catch {
    return null;
  }
}
export function sealTransaction(transaction: OAuthTransaction): Promise<string> {
  return seal("transaction", transaction);
}
export async function readTransaction(value: string | undefined): Promise<OAuthTransaction | null> {
  const parsed = transactionSchema.safeParse(await open("transaction", value));
  if (!parsed.success) return null;
  const age = Date.now() - parsed.data.createdAt;
  return age >= 0 && age <= TRANSACTION_MAX_AGE * 1000 ? parsed.data : null;
}
function isSession(name: string): boolean {
  return name === SESSION_COOKIE || /^playaos_session\.\d+$/.test(name);
}
export async function readSessionCookie(entries: CookieEntry[]): Promise<SessionPayload | null> {
  const values = new Map(entries.map((c) => [c.name, c.value]));
  let value = values.get(SESSION_COOKIE);
  if (value === undefined) {
    const chunks: string[] = [];
    for (let i = 0; values.has(`${SESSION_COOKIE}.${i}`); i++) chunks.push(values.get(`${SESSION_COOKIE}.${i}`) ?? "");
    value = chunks.length ? chunks.join("") : undefined;
  }
  const parsed = sessionSchema.safeParse(await open("session", value));
  return parsed.success ? parsed.data : null;
}
export async function sessionCookieWrites(session: SessionPayload, existing: CookieEntry[]): Promise<CookieWrite[]> {
  const value = await seal("session", sessionSchema.parse(session));
  const writes: CookieWrite[] = [];
  if (value.length <= CHUNK_SIZE) writes.push({ name: SESSION_COOKIE, value, maxAge: SESSION_MAX_AGE });
  else
    for (let i = 0; i * CHUNK_SIZE < value.length; i++)
      writes.push({
        name: `${SESSION_COOKIE}.${i}`,
        value: value.slice(i * CHUNK_SIZE, (i + 1) * CHUNK_SIZE),
        maxAge: SESSION_MAX_AGE,
      });
  const names = new Set(writes.map((c) => c.name));
  return [...writes, ...clearSessionCookieWrites(existing).filter((c) => !names.has(c.name))];
}
export function clearSessionCookieWrites(existing: CookieEntry[]): CookieWrite[] {
  return existing.filter((c) => isSession(c.name)).map((c) => ({ name: c.name, value: "", maxAge: 0 }));
}
