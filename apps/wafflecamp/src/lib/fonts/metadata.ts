/**
 * Client-safe font metadata. Does NOT import `next/font/google` — keeping this
 * file free of font loader calls so it can be imported from client components
 * without pulling Next.js's font instantiation into the client bundle.
 *
 * The actual font loader calls live in `./registry.ts` (server-only).
 */

export const FONT_KEYS = [
  "inter",
  "roboto",
  "poppins",
  "geist",
  "geistMono",
  "jakarta",
  "nunito",
  "gabriela",
  "outfit",
  "manrope",
  "dmSans",
  "greatVibes",
] as const;

export type FontKey = (typeof FONT_KEYS)[number];

export const FONT_LABELS: Record<FontKey, string> = {
  inter: "Inter",
  roboto: "Roboto",
  poppins: "Poppins",
  geist: "Geist",
  geistMono: "Geist Mono",
  jakarta: "Plus Jakarta Sans",
  nunito: "Nunito",
  gabriela: "Gabriela",
  outfit: "Outfit",
  manrope: "Manrope",
  dmSans: "DM Sans",
  greatVibes: "Great Vibes",
};
