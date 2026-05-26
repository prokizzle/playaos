"use client";

import { Button } from "@playaos/ui-kit";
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
    <fieldset className="flex gap-2 border-none p-0" aria-label="Theme mode">
      {THEME_MODE_OPTIONS.map((option) => {
        const Icon = ICONS[option.value];
        const isActive = themeMode === option.value;
        return (
          <Button
            key={option.value}
            variant={isActive ? "primary" : "ghost"}
            size="sm"
            aria-pressed={isActive}
            onClick={() => handleChange(option.value)}
            className="gap-2"
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
            {option.label}
          </Button>
        );
      })}
    </fieldset>
  );
}
