export const THEME_MODE_OPTIONS = [
  { label: "Light", value: "light" },
  { label: "Dark", value: "dark" },
  { label: "System", value: "system" },
] as const;

export const THEME_MODE_VALUES = THEME_MODE_OPTIONS.map((o) => o.value);
export type ThemeMode = (typeof THEME_MODE_VALUES)[number];
export type ResolvedThemeMode = "light" | "dark";

// DaisyUI built-in themes
export const DAISYUI_THEME_OPTIONS = [
  { label: "Waffles Light", value: "waffles-light", dark: false },
  { label: "Light", value: "light", dark: false },
  { label: "Dark", value: "dark", dark: true },
  { label: "Cupcake", value: "cupcake", dark: false },
  { label: "Bumblebee", value: "bumblebee", dark: false },
  { label: "Emerald", value: "emerald", dark: false },
  { label: "Corporate", value: "corporate", dark: false },
  { label: "Synthwave", value: "synthwave", dark: true },
  { label: "Retro", value: "retro", dark: false },
  { label: "Cyberpunk", value: "cyberpunk", dark: false },
  { label: "Valentine", value: "valentine", dark: false },
  { label: "Halloween", value: "halloween", dark: true },
  { label: "Garden", value: "garden", dark: false },
  { label: "Forest", value: "forest", dark: true },
  { label: "Aqua", value: "aqua", dark: false },
  { label: "Lofi", value: "lofi", dark: false },
  { label: "Pastel", value: "pastel", dark: false },
  { label: "Fantasy", value: "fantasy", dark: false },
  { label: "Wireframe", value: "wireframe", dark: false },
  { label: "Black", value: "black", dark: true },
  { label: "Luxury", value: "luxury", dark: true },
  { label: "Dracula", value: "dracula", dark: true },
  { label: "CMYK", value: "cmyk", dark: false },
  { label: "Autumn", value: "autumn", dark: false },
  { label: "Business", value: "business", dark: true },
  { label: "Acid", value: "acid", dark: false },
  { label: "Lemonade", value: "lemonade", dark: false },
  { label: "Night", value: "night", dark: true },
  { label: "Coffee", value: "coffee", dark: true },
  { label: "Winter", value: "winter", dark: false },
  { label: "Dim", value: "dim", dark: true },
  { label: "Nord", value: "nord", dark: false },
  { label: "Sunset", value: "sunset", dark: true },
] as const;

export const DAISYUI_THEME_VALUES = DAISYUI_THEME_OPTIONS.map((t) => t.value);
export type DaisyUITheme = (typeof DAISYUI_THEME_OPTIONS)[number]["value"];

// --- generated:themePresets:start ---

export const THEME_PRESET_OPTIONS = [
  {
    label: "Default",
    value: "default",
    primary: {
      light: "oklch(0.488 0.243 264.376)",
      dark: "oklch(0.488 0.243 264.376)",
    },
  },
  {
    label: "Brutalist",
    value: "brutalist",
    primary: {
      light: "oklch(0.6489 0.237 26.9728)",
      dark: "oklch(0.7044 0.1872 23.1858)",
    },
  },
  {
    label: "Soft Pop",
    value: "soft-pop",
    primary: {
      light: "oklch(0.5106 0.2301 276.9656)",
      dark: "oklch(0.6801 0.1583 276.9349)",
    },
  },
  {
    label: "Tangerine",
    value: "tangerine",
    primary: {
      light: "oklch(0.64 0.17 36.44)",
      dark: "oklch(0.64 0.17 36.44)",
    },
  },
] as const;

export const THEME_PRESET_VALUES = THEME_PRESET_OPTIONS.map((p) => p.value);

export type ThemePreset = (typeof THEME_PRESET_OPTIONS)[number]["value"];

// --- generated:themePresets:end ---
