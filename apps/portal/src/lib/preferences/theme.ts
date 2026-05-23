export const THEME_MODE_OPTIONS = [
  { label: "Light", value: "light" },
  { label: "Dark", value: "dark" },
  { label: "System", value: "system" },
] as const;

export const THEME_MODE_VALUES = THEME_MODE_OPTIONS.map((o) => o.value);
export type ThemeMode = (typeof THEME_MODE_VALUES)[number];
export type ResolvedThemeMode = "light" | "dark";

// DaisyUI themes — keep in sync with globals.css @plugin "daisyui" themes list
export const DAISYUI_THEME_OPTIONS = [
  { label: "Black Rock", value: "blackrock", dark: false },
  { label: "Black Rock Dark", value: "blackrock-dark", dark: true },
  { label: "Cupcake", value: "cupcake", dark: false },
  { label: "Lemonade", value: "lemonade", dark: false },
  { label: "Nord", value: "nord", dark: false },
  { label: "Corporate", value: "corporate", dark: false },
  { label: "Autumn", value: "autumn", dark: false },
  { label: "Forest", value: "forest", dark: true },
  { label: "Dracula", value: "dracula", dark: true },
  { label: "Sunset", value: "sunset", dark: true },
] as const;

export const DAISYUI_THEME_VALUES = DAISYUI_THEME_OPTIONS.map((t) => t.value);
export type DaisyUITheme = (typeof DAISYUI_THEME_OPTIONS)[number]["value"];
