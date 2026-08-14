export interface InviteCandidate {
  id: string;
  firstName: string;
  lastName: string;
  /** Kept for local search matching only — never rendered (avatar + "First L." only). */
  email: string | null;
}

function containsCI(haystack: string, needle: string): boolean {
  return haystack.toLowerCase().includes(needle.toLowerCase());
}

/** Every character of `needle` appears in `haystack` in order, not necessarily contiguous. */
function isOrderedSubsequence(haystack: string, needle: string): boolean {
  let i = 0;
  const h = haystack.toLowerCase();
  const n = needle.toLowerCase();
  for (const ch of h) {
    if (i < n.length && ch === n[i]) i++;
  }
  return i === n.length;
}

/**
 * Match predicate for the invite candidate search (no ranking/sorting — callers just
 * filter by this): name fields via CONTAINS, email local-part via ordered-subsequence
 * (3+ chars), full address via CONTAINS only when the query contains "@". A bare
 * domain-ish query never matches by domain alone — that's what let a single-domain
 * camp's roster cross-match on every search.
 */
export function matchesInviteQuery(candidate: InviteCandidate, query: string): boolean {
  const q = query.trim();
  if (!q) return false;

  if (
    containsCI(candidate.firstName, q) ||
    containsCI(candidate.lastName, q) ||
    containsCI(`${candidate.firstName} ${candidate.lastName}`, q)
  ) {
    return true;
  }

  const email = candidate.email ?? "";
  if (!email) return false;

  if (q.includes("@")) {
    return containsCI(email, q);
  }

  const localPart = email.split("@")[0] ?? "";
  return q.length >= 3 && isOrderedSubsequence(localPart, q);
}

/** "First L." — the only name form ever rendered to the inviter. */
export function formatCandidateLabel(candidate: Pick<InviteCandidate, "firstName" | "lastName">): string {
  const first = candidate.firstName.trim();
  const lastInitial = candidate.lastName.trim().charAt(0);
  return lastInitial ? `${first} ${lastInitial}.` : first;
}
