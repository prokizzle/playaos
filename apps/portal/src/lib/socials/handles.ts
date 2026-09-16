/** Shared social handle/URL helpers for applicant free-text socials (PLA-1087). */

export const normalizeAtHandle = (handle: string): string => {
  const trimmed = handle.trim();
  return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
};

export const buildFacebookUrl = (facebook: string): string => {
  const trimmed = facebook.trim();
  return /^https?:\/\//.test(trimmed) ? trimmed : `https://facebook.com/${encodeURIComponent(trimmed)}`;
};

export const buildSocialHref = (platform: "instagram" | "twitter" | "tiktok", handle: string): string => {
  const clean = encodeURIComponent(handle.trim().replace(/^@/, ""));
  if (platform === "instagram") return `https://instagram.com/${clean}`;
  if (platform === "twitter") return `https://x.com/${clean}`;
  return `https://tiktok.com/@${clean}`;
};
