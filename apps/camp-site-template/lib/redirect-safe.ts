// Validates a `return_to` path so sign-in can never send a member to another origin.
// Accepts only a same-origin path: one leading "/", no scheme, no "//" or "/\" prefix, including
// after dot-segment normalisation ("/x/..//evil" normalises to "//evil").
const PROBE_ORIGIN = "https://camp.invalid";

export function safeReturnTo(raw: string | null | undefined, fallback = "/member"): string {
  if (typeof raw !== "string" || !raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\")) return fallback;
  try {
    const probe = new URL(raw, PROBE_ORIGIN);
    if (probe.origin !== PROBE_ORIGIN) return fallback;
    const normalized = probe.pathname + probe.search + probe.hash;
    return normalized.startsWith("//") || normalized.startsWith("/\\") ? fallback : normalized;
  } catch {
    return fallback;
  }
}
