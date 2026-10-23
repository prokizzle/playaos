/**
 * Shelter invite candidates — the attending members a shelter owner may invite.
 *
 * Lives outside the `"use server"` action module so the server action and the
 * client-side combobox can share the shape and the pure helpers.
 *
 * The candidate list is small (one camp year of attending members), so it is
 * fetched once and searched locally — the same prefetch-then-tokenize model
 * typeahead.js/Bloodhound used, minus the jQuery.
 */

import { type KeyOption, type MatchSorterOptions, matchSorter, rankings } from "match-sorter";

/** A member eligible to receive a shelter invitation. */
export interface ShelterInviteCandidate {
  id: string;
  firstName: string;
  lastName: string;
  /** First name + last initial, e.g. "Nick P." — the only name the row renders. */
  displayName: string;
  /** Matched against for search; never rendered. */
  email: string;
  photoUrl: string | null;
  gravatarUrl: string | null;
}

/** Cap on rendered suggestions — this is a picker, not the directory. */
export const MAX_INVITE_SUGGESTIONS = 8;

/**
 * First name plus last initial, e.g. "Nick P.".
 *
 * Falls back to splitting the generated `name` column for profiles that predate
 * the first/last split or carry blank name parts.
 */
export function formatFirstNameLastInitial(
  firstName: string | null | undefined,
  lastName: string | null | undefined,
  fallbackName?: string | null,
): string {
  const first = (firstName ?? "").trim();
  const last = (lastName ?? "").trim();

  if (first && last) return `${first} ${last[0].toUpperCase()}.`;
  if (first) return first;

  // A two-part fallback still yields the intended shape, so it beats a bare
  // last name; a one-part fallback does not, so the last name wins there.
  const parts = (fallbackName ?? "").trim().split(/\s+/).filter(Boolean);
  if (parts.length > 1) return `${parts[0]} ${parts[parts.length - 1][0].toUpperCase()}.`;
  if (last) return last;
  if (parts.length === 1) return parts[0];

  return "Unknown member";
}

/** Below this length, subsequence matching is too loose to be useful. */
const FUZZY_MIN_QUERY_LENGTH = 3;

/** The part of an address before "@" — the only part that identifies a person. */
function emailLocalPart(email: string): string {
  const at = email.indexOf("@");
  return at === -1 ? email : email.slice(0, at);
}

const NAME_KEYS: ReadonlyArray<KeyOption<ShelterInviteCandidate>> = [
  (candidate) => candidate.firstName,
  (candidate) => candidate.lastName,
  (candidate) => `${candidate.firstName} ${candidate.lastName}`,
  // Owners type back what the row shows them, e.g. "Leo W.".
  (candidate) => candidate.displayName,
];

// Names require at least a contiguous substring hit — subsequence matching on
// names this short returns nearly everyone.
const NAME_OPTIONS: MatchSorterOptions<ShelterInviteCandidate> = {
  keys: NAME_KEYS,
  threshold: rankings.CONTAINS,
};

const LOCAL_PART_KEYS: ReadonlyArray<KeyOption<ShelterInviteCandidate>> = [
  (candidate) => emailLocalPart(candidate.email),
];

// Email matching deliberately ignores the domain. A camp mostly shares a handful
// of providers, so subsequence-matching the whole address makes the letters of
// "@gmail.com" match nearly every query — "ampl" would return everyone.
const FUZZY_LOCAL_PART_OPTIONS: MatchSorterOptions<ShelterInviteCandidate> = {
  keys: LOCAL_PART_KEYS,
  threshold: rankings.MATCHES,
};

const STRICT_LOCAL_PART_OPTIONS: MatchSorterOptions<ShelterInviteCandidate> = {
  keys: LOCAL_PART_KEYS,
  threshold: rankings.CONTAINS,
};

// Searching a domain is only possible by typing the "@", which makes it a
// deliberate act rather than an accident of short queries.
const FULL_ADDRESS_OPTIONS: MatchSorterOptions<ShelterInviteCandidate> = {
  keys: [(candidate: ShelterInviteCandidate) => candidate.email],
  threshold: rankings.CONTAINS,
};

/**
 * Names first, then email matches the name pass did not already find.
 *
 * Each field gets its own `matchSorter` pass rather than being a sibling key:
 * match-sorter resolves a rank tie in favour of the earlier key and then applies
 * *that* key's threshold, so a per-key email threshold is silently shadowed by
 * the name keys.
 */
function rankByNameThenEmail(candidates: readonly ShelterInviteCandidate[], value: string): ShelterInviteCandidate[] {
  const passes: ShelterInviteCandidate[][] = [
    matchSorter(candidates, value, NAME_OPTIONS),
    matchSorter(
      candidates,
      value,
      value.length >= FUZZY_MIN_QUERY_LENGTH ? FUZZY_LOCAL_PART_OPTIONS : STRICT_LOCAL_PART_OPTIONS,
    ),
  ];

  if (value.includes("@")) passes.push(matchSorter(candidates, value, FULL_ADDRESS_OPTIONS));

  const seen = new Set<ShelterInviteCandidate>();
  const merged: ShelterInviteCandidate[] = [];
  for (const pass of passes) {
    for (const candidate of pass) {
      if (seen.has(candidate)) continue;
      seen.add(candidate);
      merged.push(candidate);
    }
  }

  return merged;
}

/**
 * Rank invite candidates against a free-text query.
 *
 * Matches first name, last name, the two combined, the rendered display name,
 * and — fuzzily — the local part of the email. The domain only matches when the
 * query contains an "@". An empty query returns the head of the list so the
 * combobox has something to show on focus.
 */
export function searchInviteCandidates(
  candidates: readonly ShelterInviteCandidate[],
  query: string,
  limit: number = MAX_INVITE_SUGGESTIONS,
): ShelterInviteCandidate[] {
  const trimmed = query.trim();
  if (!trimmed) return candidates.slice(0, limit);

  const ranked = rankByNameThenEmail(candidates, trimmed);

  const tokens = trimmed.split(/\s+/);
  if (tokens.length < 2) return ranked.slice(0, limit);

  // Ranking the whole query misses reordered input ("parker nick"), so also
  // AND the tokens together and append whatever the ranked pass did not find.
  let intersection: readonly ShelterInviteCandidate[] = candidates;
  for (const token of tokens) {
    intersection = rankByNameThenEmail(intersection, token);
  }

  const alreadyRanked = new Set(ranked);
  return [...ranked, ...intersection.filter((candidate) => !alreadyRanked.has(candidate))].slice(0, limit);
}
