/**
 * Local copy of `@playa-os/portal-infra/axiom/redact` (ADR-137). Camp websites consume only public
 * `@playaos/*` contracts, never internal `@playa-os/*` packages, so the Axiom wiring is duplicated here.
 * Keep the two copies in step.
 */
/**
 * Strip credentials from log events before they leave the process.
 *
 * Callers pass free-form messages and `extra` objects, so a token can arrive by accident (a request
 * object, a provider error that echoes its headers). Keys that name a credential are replaced wholesale,
 * and bearer tokens, JWTs and Axiom tokens are masked wherever they appear inside a string, messages
 * included. Returns a copy; the input is untouched.
 */

export const REDACTED = "[REDACTED]";
const CIRCULAR = "[Circular]";
const MAX_DEPTH = 8;

/** A key is a credential when any of its words is one of these (`clientSecret`, `SET_COOKIE`, `otpCode`). */
const SENSITIVE_WORDS = new Set([
  "secret",
  "secrets",
  "password",
  "passwd",
  "authorization",
  "cookie",
  "cookies",
  "credential",
  "credentials",
  "jwt",
  "session",
  "signature",
  "otp",
]);
/** Whole-key spellings that run the words together (`apikey`, `accesstoken`). */
const SENSITIVE_COMPOUNDS = new Set(["apikey", "privatekey", "accesstoken", "refreshtoken", "idtoken"]);
/** Boolean-style prefixes: `hasToken` and `isSession` describe a credential without carrying one. */
const DESCRIPTIVE_PREFIXES = new Set(["has", "is", "should", "can"]);

const BEARER_VALUE = /\bBearer\s+[A-Za-z0-9._~+/=-]+/g;
const JWT_VALUE = /\beyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]*/g;
const AXIOM_TOKEN_VALUE = /\bxaa[tp]-[A-Za-z0-9-]+/g;

function keyWords(key: string): string[] {
  return key
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
}

/** True when a field name names a credential. `tokenExpiresAt` and `statusCode` do not; `accessToken` and `code` do. */
export function isSensitiveKey(key: string): boolean {
  const words = keyWords(key);
  if (words.length === 0) return false;
  if (DESCRIPTIVE_PREFIXES.has(words[0]) && words.length > 1) return false;
  if (words.length === 1 && words[0] === "code") return true;
  if (SENSITIVE_COMPOUNDS.has(words.join(""))) return true;
  const last = words[words.length - 1];
  if (last === "token" || last === "tokens") return true;
  if (last === "key" && (words.includes("api") || words.includes("private") || words.includes("secret"))) return true;
  return words.some((word) => SENSITIVE_WORDS.has(word));
}

/** Mask bearer tokens, JWTs and Axiom tokens anywhere in a string. */
export function redactString(value: string): string {
  return value
    .replace(BEARER_VALUE, `Bearer ${REDACTED}`)
    .replace(JWT_VALUE, REDACTED)
    .replace(AXIOM_TOKEN_VALUE, REDACTED);
}

function redact(value: unknown, depth: number, seen: WeakSet<object>): unknown {
  if (typeof value === "string") return redactString(value);
  if (typeof value !== "object" || value === null) return value;
  if (seen.has(value)) return CIRCULAR;
  if (depth >= MAX_DEPTH) return "[Truncated]";
  seen.add(value);

  if (Array.isArray(value)) {
    const result = value.map((item) => redact(item, depth + 1, seen));
    seen.delete(value);
    return result;
  }

  const result: Record<string, unknown> = {};
  for (const [key, child] of Object.entries(value)) {
    result[key] = isSensitiveKey(key) ? REDACTED : redact(child, depth + 1, seen);
  }
  seen.delete(value);
  return result;
}

export function redactSecrets<T>(value: T): T {
  return redact(value, 0, new WeakSet()) as T;
}
