"use client";

import { useEffect } from "react";

import { themeChange } from "theme-change";

import { DAISYUI_THEME_OPTIONS, type DaisyUITheme } from "@/lib/preferences/theme";

interface ThemeSelectorProps {
  className?: string;
}

export function ThemeSelector({ className }: ThemeSelectorProps) {
  useEffect(() => {
    themeChange(false);
  }, []);

  return (
    <select data-choose-theme className={`select select-bordered ${className ?? ""}`} defaultValue="">
      <option value="" disabled>
        Choose theme
      </option>
      <optgroup label="Light Themes">
        {DAISYUI_THEME_OPTIONS.filter((t) => !t.dark).map((theme) => (
          <option key={theme.value} value={theme.value}>
            {theme.label}
          </option>
        ))}
      </optgroup>
      <optgroup label="Dark Themes">
        {DAISYUI_THEME_OPTIONS.filter((t) => t.dark).map((theme) => (
          <option key={theme.value} value={theme.value}>
            {theme.label}
          </option>
        ))}
      </optgroup>
    </select>
  );
}

interface ThemeButtonProps {
  theme: DaisyUITheme;
  children: React.ReactNode;
  className?: string;
}

export function ThemeButton({ theme, children, className }: ThemeButtonProps) {
  useEffect(() => {
    themeChange(false);
  }, []);

  return (
    <button type="button" data-set-theme={theme} className={className}>
      {children}
    </button>
  );
}

interface ThemeToggleProps {
  themes: [DaisyUITheme, DaisyUITheme];
  className?: string;
  children?: React.ReactNode;
}

export function ThemeToggle({ themes, className, children }: ThemeToggleProps) {
  useEffect(() => {
    themeChange(false);
  }, []);

  return (
    <button type="button" data-toggle-theme={themes.join(",")} className={className}>
      {children ?? "Toggle Theme"}
    </button>
  );
}
