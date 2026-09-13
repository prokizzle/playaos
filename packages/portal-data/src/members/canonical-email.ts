/**
 * Email identity for matching an inbound address to an existing person.
 *
 * Gmail delivers `sam.sample23@gmail.com` and `samsample23@gmail.com` to the
 * same inbox, but they are different strings. Matching Givebutter payers on the
 * raw address let a dotted variant mint a phantom profile that held the payment
 * while the real account showed unpaid (WAFW-462).
 *
 * Policy, decided for PLA-1186:
 *
 * - **Dots are ignored** in the local part for `gmail.com` / `googlemail.com`, and
 *   `googlemail.com` is folded into `gmail.com` — both are the same mailbox.
 * - **`+tag` is kept significant.** WAFW-462 proposed truncating at `+` too, but
 *   plus-addressing is used deliberately for separate test identities (e.g. a
 *   `name+test@gmail.com` profile alongside `name@gmail.com`), and folding them
 *   would merge two accounts the owner meant to keep apart.
 * - **Every other domain is left exact** (lowercased only). Dots are significant
 *   at most providers, so stripping them elsewhere would conflate real people.
 *
 * The local part is split on the **first** `@`, matching Postgres `split_part` so
 * the SQL-side comparison in `resolveOrgProfileByEmail` agrees with this function.
 */

const GMAIL_DOMAINS: ReadonlySet<string> = new Set(["gmail.com", "googlemail.com"]);

function splitAddress(email: string): { local: string; domain: string } | null {
  const normalized = email.trim().toLowerCase();
  const at = normalized.indexOf("@");
  if (at <= 0 || at === normalized.length - 1) return null;
  return { local: normalized.slice(0, at), domain: normalized.slice(at + 1) };
}

/** True when the address is on a domain where dots in the local part are ignored. */
export function isGmailAddress(email: string): boolean {
  const parts = splitAddress(email);
  return parts !== null && GMAIL_DOMAINS.has(parts.domain);
}

/**
 * The dot-free local part of a Gmail address (`+tag` preserved), or `null` for any
 * other domain. This is the value compared against
 * `replace(lower(split_part(email, '@', 1)), '.', '')` in SQL.
 */
export function gmailLocalKey(email: string): string | null {
  const parts = splitAddress(email);
  if (parts === null || !GMAIL_DOMAINS.has(parts.domain)) return null;
  return parts.local.replaceAll(".", "");
}

/**
 * A comparable identity for an email address. Two addresses that reach the same
 * person under the policy above return the same string.
 */
export function canonicalEmail(email: string): string {
  const parts = splitAddress(email);
  if (parts === null) return email.trim().toLowerCase();
  if (!GMAIL_DOMAINS.has(parts.domain)) return `${parts.local}@${parts.domain}`;
  return `${parts.local.replaceAll(".", "")}@gmail.com`;
}
