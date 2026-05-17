function hasDangerousControlChar(s: string): boolean {
  for (let i = 0; i < s.length; i++) {
    const code = s.charCodeAt(i);
    if (code === 127 || code < 32) return true;
  }
  return false;
}

/** Path-only redirect target staged in session-mode auth handoffs (never absolute URLs). */
export function sanitizeSessionRelativePath(candidate: string | null): string | null {
  if (!candidate) return null;
  const trimmed = candidate.trim();
  if (trimmed.startsWith("//")) return null;
  if (!trimmed.startsWith("/")) return null;
  if (hasDangerousControlChar(trimmed)) return null;
  return trimmed;
}
