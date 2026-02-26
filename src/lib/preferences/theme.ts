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
