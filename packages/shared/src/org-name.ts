/** Shown wherever a camp name is rejected by {@link isReservedOrgName}. */
export const RESERVED_ORG_NAME_MESSAGE = 'Camp names can\'t include "PlayaOS". Please choose another name.';

/** Characters that read as a letter of "playaos": digits, capital I, and Cyrillic and Greek lookalikes. */
const LOOKALIKES: Record<string, string> = {
  "0": "o",
  "1": "l",
  "|": "l",
  i: "l",
  а: "a",
  о: "o",
  р: "p",
  ѕ: "s",
  у: "y",
  і: "l",
  ӏ: "l",
  α: "a",
  ο: "o",
  ρ: "p",
  υ: "y",
  ι: "l",
};

/**
 * Whether a camp name reads as the platform's own name. The OAuth consent screen says
 * "Sign in to {camp name}", so a camp called "PlayaOS" could pass its site off as the platform.
 *
 * Spaced forms ("Playa OS", "P.l.a.y.a.O.S") match only as whole words, so "Playa Oscar" stays
 * allowed. The lookalike list covers common substitutions, not every Unicode confusable.
 */
export function isReservedOrgName(name: string): boolean {
  const skeleton = name
    .replace(/[™®©℠]/g, " ")
    .normalize("NFKD")
    .replace(/[\p{M}\p{Cf}]/gu, "")
    .toLowerCase()
    .replace(/./gu, (char) => LOOKALIKES[char] ?? char)
    .replace(/[^a-z0-9]+/g, " ");
  return /playaos|(?:^| )p ?l ?a ?y ?a ?o ?s(?![a-z])/.test(skeleton);
}
