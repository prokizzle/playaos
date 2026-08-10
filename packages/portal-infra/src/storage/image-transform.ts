/**
 * Supabase Storage image transforms (PLA-333).
 *
 * Pro-plan render endpoint: rewrite
 *   /storage/v1/object/public/<bucket>/<path>
 * to
 *   /storage/v1/render/image/public/<bucket>/<path>?width=&height=&resize=&format=&quality=
 *
 * Non-Supabase URLs (Gravatar, data URLs, etc.) pass through unchanged.
 */

export type ImageTransformOptions = {
  width?: number;
  height?: number;
  /** Default cover — avatars crop to square. */
  resize?: "cover" | "contain" | "fill";
  format?: "origin" | "webp";
  quality?: number;
};

/** Pixel edge length requested from the transform API for each Avatar size (2× CSS). */
export const AVATAR_TRANSFORM_PX = {
  sm: 64,
  md: 96,
  lg: 160,
  xl: 192,
} as const;

export type AvatarSize = keyof typeof AVATAR_TRANSFORM_PX;

const OBJECT_PUBLIC = "/storage/v1/object/public/";
const RENDER_PUBLIC = "/storage/v1/render/image/public/";

/**
 * Apply on-the-fly image transforms to a Supabase Storage public object URL
 * (or an existing render/image URL from the SDK). Safe to call with any string —
 * returns the input when it is not a Supabase public storage URL.
 */
export function applyImageTransform(url: string, options: ImageTransformOptions): string {
  if (!url?.includes("/storage/v1/")) return url;

  try {
    const u = new URL(url);
    const objectIdx = u.pathname.indexOf(OBJECT_PUBLIC);
    const renderIdx = u.pathname.indexOf(RENDER_PUBLIC);

    if (objectIdx !== -1) {
      u.pathname = u.pathname.slice(0, objectIdx) + RENDER_PUBLIC + u.pathname.slice(objectIdx + OBJECT_PUBLIC.length);
    } else if (renderIdx === -1) {
      return url;
    }

    // Drop stale transform query params if re-applying / merging with SDK output.
    for (const key of ["width", "height", "resize", "format", "quality"]) {
      u.searchParams.delete(key);
    }

    if (options.width != null) u.searchParams.set("width", String(options.width));
    if (options.height != null) u.searchParams.set("height", String(options.height));
    if (options.resize) u.searchParams.set("resize", options.resize);
    if (options.format) u.searchParams.set("format", options.format);
    if (options.quality != null) u.searchParams.set("quality", String(options.quality));

    return u.toString();
  } catch {
    return url;
  }
}

/** Avatar-optimized transform: square cover crop + WebP. */
export function avatarImageUrl(url: string | null | undefined, size: AvatarSize = "md"): string | null {
  if (!url?.trim()) return null;
  const px = AVATAR_TRANSFORM_PX[size];
  return applyImageTransform(url.trim(), {
    width: px,
    height: px,
    resize: "cover",
    format: "webp",
    quality: 75,
  });
}
