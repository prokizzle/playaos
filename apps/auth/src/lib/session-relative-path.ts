function hasDangerousControlChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code === 127 || code < 32) return true;
  }
  return false;
}

const PROBE_ORIGIN = "https://session-path.invalid";

/**
 * True when the WHATWG URL parser (which treats "\\" as "/" and collapses dot segments) keeps the
 * candidate on the probe origin and does not turn it into a protocol-relative "//host" path.
 */
function staysSameOrigin(path: string): boolean {
  try {
    const resolved = new URL(path, PROBE_ORIGIN);
    return resolved.origin === PROBE_ORIGIN && !resolved.pathname.startsWith("//");
  } catch {
    return false;
  }
}

/** Path-only redirect target staged in session-mode auth handoffs (never absolute URLs). */
export function sanitizeSessionRelativePath(candidate: string | null): string | null {
  if (!candidate) return null;
  const trimmed = candidate.trim();
  if (trimmed.startsWith("//")) return null;
  if (!trimmed.startsWith("/")) return null;
  if (hasDangerousControlChar(trimmed)) return null;
  // Backslashes (raw or percent-encoded) are read as "/" by URL parsers: "/\\evil.com" is off-origin.
  if (trimmed.includes("\\") || /%5c/i.test(trimmed)) return null;
  if (!staysSameOrigin(trimmed)) return null;
  return trimmed;
}
