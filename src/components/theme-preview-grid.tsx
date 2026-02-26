"use client";

import { useEffect, useState } from "react";

import { themeChange } from "theme-change";

import { DAISYUI_THEME_OPTIONS, type DaisyUITheme } from "@/lib/preferences/theme";

interface ThemePreviewGridProps {
  className?: string;
}

export function ThemePreviewGrid({ className }: ThemePreviewGridProps) {
  const [currentTheme, setCurrentTheme] = useState<string>("");

  useEffect(() => {
    themeChange(false);
    // Read initial theme from localStorage or data-theme attribute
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

  return (
    <div className={`grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 ${className ?? ""}`}>
      {DAISYUI_THEME_OPTIONS.map((theme) => (
        <button
          key={theme.value}
          type="button"
          onClick={() => handleThemeSelect(theme.value)}
          className={`group relative overflow-hidden rounded-lg border-2 transition-all ${
            currentTheme === theme.value
              ? "border-primary ring-2 ring-primary/20"
              : "border-base-300 hover:border-base-content/20"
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
          <div
            data-theme={theme.value}
            className="flex items-center justify-between bg-base-200 px-2 py-1 text-base-content"
          >
            <span className="truncate font-medium text-xs">{theme.label}</span>
            {theme.dark && <span className="ml-1 rounded bg-base-300 px-1 text-[10px]">dark</span>}
          </div>
          {currentTheme === theme.value && (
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
      ))}
    </div>
  );
}
