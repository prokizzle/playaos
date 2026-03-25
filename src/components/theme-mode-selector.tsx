"use client";

import { Monitor, Moon, Sun } from "lucide-react";

import { persistPreference } from "@/lib/preferences/preferences-storage";
import { THEME_MODE_OPTIONS, type ThemeMode } from "@/lib/preferences/theme";
import { usePreferencesStore } from "@/stores/preferences/preferences-provider";

const ICONS: Record<ThemeMode, typeof Sun> = {
  light: Sun,
  dark: Moon,
  system: Monitor,
};

export function ThemeModeSelector() {
  const themeMode = usePreferencesStore((s) => s.themeMode);
  const setThemeMode = usePreferencesStore((s) => s.setThemeMode);

  function handleChange(mode: ThemeMode) {
    setThemeMode(mode);
    persistPreference("theme_mode", mode);
  }

  return (
    <div className="flex gap-2" role="radiogroup" aria-label="Theme mode">
      {THEME_MODE_OPTIONS.map((option) => {
        const Icon = ICONS[option.value];
        const isActive = themeMode === option.value;
        return (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={isActive}
            onClick={() => handleChange(option.value)}
            className={`btn btn-sm gap-2 ${isActive ? "btn-primary" : "btn-ghost"}`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {option.label}
          </button>
        );
      })}
    </div>
  );
}
