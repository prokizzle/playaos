"use client";

import { useEffect, useState } from "react";

import { Moon, Palette, Sun } from "lucide-react";

import { DAISYUI_THEME_OPTIONS, type DaisyUITheme } from "@/lib/preferences/theme";

export default function AdminThemeSettingsPage() {
  const [currentTheme, setCurrentTheme] = useState<string>("waffles-light");
  const [mounted, setMounted] = useState(false);

  useEffect(() => {
    setMounted(true);

    // Read initial theme
    const stored = localStorage.getItem("theme");
    const fromAttr = document.documentElement.getAttribute("data-theme");
    setCurrentTheme(stored ?? fromAttr ?? "waffles-light");

    // Listen for theme changes
    const observer = new MutationObserver((mutations) => {
      for (const mutation of mutations) {
        if (mutation.attributeName === "data-theme") {
          const newTheme = document.documentElement.getAttribute("data-theme");
          if (newTheme) setCurrentTheme(newTheme);
        }
      }
    });

    observer.observe(document.documentElement, { attributes: true });
    return () => observer.disconnect();
  }, []);

  const handleThemeSelect = (theme: DaisyUITheme) => {
    document.documentElement.setAttribute("data-theme", theme);
    localStorage.setItem("theme", theme);
    setCurrentTheme(theme);
  };

  const lightThemes = DAISYUI_THEME_OPTIONS.filter((t) => !t.dark);
  const darkThemes = DAISYUI_THEME_OPTIONS.filter((t) => t.dark);

  if (!mounted) {
    return (
      <div className="container max-w-4xl py-8">
        <div className="mb-8">
          <h1 className="font-bold text-3xl">Theme Settings</h1>
          <p className="mt-2 text-base-content/60">Loading...</p>
        </div>
      </div>
    );
  }

  return (
    <div className="container max-w-4xl py-8">
      <div className="mb-8">
        <h1 className="font-bold text-3xl">Theme Settings</h1>
        <p className="mt-2 text-base-content/60">Customize the appearance of your admin dashboard</p>
      </div>

      {/* Current Theme Preview */}
      <div className="card mb-8 bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Palette className="h-5 w-5" />
            Current Theme
          </h2>
          <p className="text-base-content/60">Preview of your selected theme</p>
          <div className="flex items-center gap-4">
            <div className="flex items-center gap-2 rounded-lg border bg-base-100 p-4">
              <div className="h-8 w-8 rounded bg-primary" />
              <div className="h-8 w-8 rounded bg-secondary" />
              <div className="h-8 w-8 rounded bg-accent" />
              <div className="h-8 w-8 rounded bg-neutral" />
            </div>
            <div>
              <p className="font-medium">
                {DAISYUI_THEME_OPTIONS.find((t) => t.value === currentTheme)?.label ?? currentTheme}
              </p>
              <p className="text-base-content/60 text-sm">
                {DAISYUI_THEME_OPTIONS.find((t) => t.value === currentTheme)?.dark ? "Dark theme" : "Light theme"}
              </p>
            </div>
          </div>
        </div>
      </div>

      {/* Light Themes */}
      <div className="card mb-8 bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Sun className="h-5 w-5" />
            Light Themes
          </h2>
          <p className="text-base-content/60">Themes optimized for daytime use</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {lightThemes.map((theme) => (
              <ThemeCard
                key={theme.value}
                theme={theme}
                isSelected={currentTheme === theme.value}
                onSelect={handleThemeSelect}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Dark Themes */}
      <div className="card bg-base-100 shadow">
        <div className="card-body">
          <h2 className="card-title flex items-center gap-2">
            <Moon className="h-5 w-5" />
            Dark Themes
          </h2>
          <p className="text-base-content/60">Themes optimized for nighttime use</p>
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4">
            {darkThemes.map((theme) => (
              <ThemeCard
                key={theme.value}
                theme={theme}
                isSelected={currentTheme === theme.value}
                onSelect={handleThemeSelect}
              />
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

interface ThemeCardProps {
  theme: (typeof DAISYUI_THEME_OPTIONS)[number];
  isSelected: boolean;
  onSelect: (theme: DaisyUITheme) => void;
}

function ThemeCard({ theme, isSelected, onSelect }: ThemeCardProps) {
  return (
    <button
      type="button"
      onClick={() => onSelect(theme.value)}
      className={`group relative overflow-hidden rounded-lg border-2 transition-all ${
        isSelected ? "border-primary ring-2 ring-primary/20" : "border-base-300 hover:border-base-content/20"
      }`}
    >
      <div data-theme={theme.value} className="bg-base-100 p-2">
        <div className="flex items-center gap-1">
          <div className="h-4 w-4 rounded bg-primary" />
          <div className="h-4 w-4 rounded bg-secondary" />
          <div className="h-4 w-4 rounded bg-accent" />
          <div className="h-4 w-4 rounded bg-neutral" />
        </div>
        <div className="mt-2 flex items-center gap-1">
          <div className="h-2 w-2 rounded-full bg-info" />
          <div className="h-2 w-2 rounded-full bg-success" />
          <div className="h-2 w-2 rounded-full bg-warning" />
          <div className="h-2 w-2 rounded-full bg-error" />
        </div>
      </div>
      <div data-theme={theme.value} className="bg-base-200 px-2 py-1 text-base-content">
        <span className="truncate font-medium text-xs">{theme.label}</span>
      </div>
      {isSelected && (
        <div className="absolute top-1 right-1">
          <div className="flex h-4 w-4 items-center justify-center rounded-full bg-primary text-primary-content">
            <svg aria-hidden="true" className="h-3 w-3" fill="currentColor" viewBox="0 0 20 20">
              <path
                fillRule="evenodd"
                d="M16.707 5.293a1 1 0 010 1.414l-8 8a1 1 0 01-1.414 0l-4-4a1 1 0 011.414-1.414L8 12.586l7.293-7.293a1 1 0 011.414 0z"
                clipRule="evenodd"
              />
            </svg>
          </div>
        </div>
      )}
    </button>
  );
}
