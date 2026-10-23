export const normalizeAtHandle = (handle: string): string => {
  const trimmed = handle.trim();
  return trimmed.startsWith("@") ? trimmed : `@${trimmed}`;
};

export const buildFacebookUrl = (facebook: string): string => {
  const trimmed = facebook.trim();
  return /^https?:\/\//.test(trimmed) ? trimmed : `https://facebook.com/${trimmed}`;
};

export const buildSocialHref = (platform: "instagram" | "twitter" | "tiktok", handle: string): string => {
  const clean = handle.trim().replace(/^@/, "");
  if (platform === "instagram") return `https://instagram.com/${clean}`;
  if (platform === "twitter") return `https://x.com/${clean}`;
  return `https://tiktok.com/@${clean}`;
};
