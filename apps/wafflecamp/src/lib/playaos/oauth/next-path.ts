/**
 * Validate the `next` destination for `/auth/playaos/start` (ADR-102 step 2).
 *
 * Prefix checks are not enough: `/\evil.example` starts with `/` but not `//`
 * and still normalizes to `https://evil.example`. So backslashes and control
 * characters are refused outright, the rest is parsed against the app origin,
 * and only a same-origin result survives, reduced to path + query + hash.
 * Null means "use the default destination".
 */
export function sanitizeNextPath(next: string | null | undefined, appOrigin: string): string | null {
  if (!next) return null;
  // biome-ignore lint/suspicious/noControlCharactersInRegex: rejecting control characters is the point
  if (/[\\\u0000-\u001f\u007f]/.test(next)) return null;
  let url: URL;
  try {
    url = new URL(next, appOrigin);
  } catch {
    return null;
  }
  if (url.origin !== new URL(appOrigin).origin) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}
