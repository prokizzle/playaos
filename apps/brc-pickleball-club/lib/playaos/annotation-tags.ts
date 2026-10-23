// BRC admin triage vocabulary. Tags are applied to individual applicants as
// a replace-set (setTags replaces the whole array). Add/remove tags here to
// change what's available in the triage UI; the server action validates every
// submitted tag against this set before calling PlayaOS.
export const BRC_TRIAGE_TAGS = [
  "strong-contributor",
  "needs-interview",
  "knows-organizer",
  "skilled-builder",
  "has-rv",
  "maybe",
] as const;

export type BrcTriageTag = (typeof BRC_TRIAGE_TAGS)[number];

export function isValidTag(tag: string): tag is BrcTriageTag {
  return (BRC_TRIAGE_TAGS as readonly string[]).includes(tag);
}
