import "server-only";

import type { MemberProfileDetails, MemberSelfProfilePatch, PlayaOSClient } from "@playaos/api-client";
import { z } from "zod";

export type MemberProfileReply<T> = { ok: true; value: T } | { ok: false; reason: string };
interface ProfileReader {
  claims: { profileId: string; orgId: string };
  client: Pick<PlayaOSClient, "members">;
}
const nullableText = z.string().nullable();
const profilePatch = z
  .object({
    firstName: z.string().trim().min(1).max(200),
    lastName: z.string().trim().max(200),
    phone: nullableText,
    emergencyContact: nullableText,
    emergencyContactName: nullableText,
    emergencyContactRelationship: nullableText,
    emergencyContactPhone: nullableText,
    birthday: z.string().date().nullable(),
    playaName: z.string().max(50).nullable(),
    bio: z.string().max(500).nullable(),
    homeCity: nullableText,
    otherAllergies: nullableText,
    dietaryRestrictions: z.array(z.string()),
    teamInterests: z.array(z.string()),
    hasEpipen: z.boolean(),
    tshirtSize: nullableText,
    referredByUserId: nullableText,
    socialMedia: z
      .object({
        instagram: nullableText.optional(),
        twitter: nullableText.optional(),
        tiktok: nullableText.optional(),
        facebook: nullableText.optional(),
      })
      .strict()
      .nullable(),
    showSocialsInDirectory: z.boolean(),
    directoryNameDisplay: z.enum(["name", "playa_name", "both"]),
  })
  .partial()
  .strict();
const editorPatch = z
  .object({
    year: z.number().int().positive().optional(),
    profile: profilePatch.optional(),
    yearsAttended: z.array(z.number().int().positive()).optional(),
  })
  .strict();

/** All reads are request-bound self reads; metadata is never guessed from a generic member row. */
export async function readMemberProfile(ctx: ProfileReader, year: number): Promise<MemberProfileDetails> {
  const data = await ctx.client.members.selfProfile({ year });
  if (data.profile.id !== ctx.claims.profileId || (data.campYear !== null && data.campYear.year !== year)) {
    throw new Error("Profile data does not match the signed-in camp member and year.");
  }
  return data;
}

/** Only supported self fields cross the boundary; the verified configured year replaces browser input. */
export async function writeMemberProfile(
  ctx: ProfileReader,
  year: number,
  patch: MemberSelfProfilePatch,
): Promise<void> {
  const parsed = editorPatch.parse(patch);
  await ctx.client.members.updateSelfProfile({ ...parsed, year });
}
