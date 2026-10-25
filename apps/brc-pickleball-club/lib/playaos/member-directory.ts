import type { DirectoryMember, PlayaOSClient } from "@playaos/api-client";
import type { DirectoryProfileCardProps } from "@playaos/ui-kit";
import { listAll } from "./pagination";
import { publicStoragePhoto } from "./storage";

interface DirectoryReader {
  claims: { orgId: string; profileId: string };
  client: Pick<PlayaOSClient, "members" | "org">;
}

async function verifyCamp(ctx: DirectoryReader) {
  const org = await ctx.client.org.get();
  if (org.id !== ctx.claims.orgId) throw new Error("Camp configuration does not match the signed-in camp.");
}

export async function readMemberDirectory(ctx: DirectoryReader): Promise<DirectoryMember[]> {
  await verifyCamp(ctx);
  return listAll((cursor) => ctx.client.members.directory({ cursor }));
}

export async function readMemberDirectoryProfile(ctx: DirectoryReader, id: string): Promise<DirectoryMember | null> {
  await verifyCamp(ctx);
  const result = await ctx.client.members.directory({ id });
  return result.data.find((member) => member.id === id) ?? null;
}

/** Photo acceptance stays aligned with the host's exact configured public storage origin. */
export function directoryPhotoSource(
  value: string | null,
  storageUrl = process.env.NEXT_PUBLIC_SUPABASE_URL,
): string | null {
  return publicStoragePhoto(value, storageUrl);
}

/** Only the member-safe response feeds the card; never spread a private profile. */
export function directoryCardProps(member: DirectoryMember): DirectoryProfileCardProps {
  const safePhoto = directoryPhotoSource(member.profilePhotoPath);
  const socials: NonNullable<DirectoryProfileCardProps["socialMedia"]> = {};
  if (member.showSocialsInDirectory) {
    for (const platform of ["instagram", "twitter", "tiktok", "facebook"] as const) {
      const value = member.socialMedia?.[platform];
      if (typeof value === "string") socials[platform] = value;
    }
  }
  return {
    className:
      "[&>div:first-child>div:first-child]:relative [&>div:first-child>div:first-child]:mb-4 [&>div:first-child>div:first-child]:h-24 [&>div:first-child>div:first-child]:w-24 [&>div:first-child>div:first-child]:overflow-hidden [&>div:first-child>div:first-child]:rounded-full [&_img]:object-cover",
    name: member.name,
    profilePhotoPath: safePhoto,
    gravatarUrl: null,
    bio: member.bio,
    homeCity: member.homeCity,
    adminTitle: null,
    role: member.role,
    customFields: null,
    // The existing card labels attendance using its own clock. Preserve API history
    // without manufacturing a current-calendar-year attendance claim.
    isAttendingThisYear: null,
    yearJoined: member.yearJoined,
    yearsAttended: member.yearsAttended,
    arrivalDate: null,
    departureDate: null,
    socialMedia: socials,
    showSocialsInDirectory: member.showSocialsInDirectory,
  };
}
