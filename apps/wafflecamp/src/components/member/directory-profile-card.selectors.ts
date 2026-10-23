type SocialMedia = {
  instagram?: string;
  twitter?: string;
  tiktok?: string;
  facebook?: string;
};

export { buildFacebookUrl, buildSocialHref, normalizeAtHandle } from "@/lib/socials/handles";

export const buildInitials = (name: string | null | undefined): string => {
  if (!name) return "";
  return name
    .split(" ")
    .map((n) => n[0])
    .join("")
    .toUpperCase()
    .slice(0, 2);
};

export const buildPhotoSrc = (profilePhotoPath: string | null, gravatarUrl: string | null): string =>
  profilePhotoPath || gravatarUrl || "";

export const computeHasSocials = (showSocials: boolean | null, socialMedia: SocialMedia | null): boolean =>
  !!(showSocials && socialMedia && Object.values(socialMedia).some((v) => v?.trim()));
