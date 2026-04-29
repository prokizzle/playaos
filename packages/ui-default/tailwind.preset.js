/** @type {import('tailwindcss').Config} */
export default {
  theme: {
    extend: {
      colors: {
        "playaos-primary": "var(--playaos-color-primary, #f97316)",
        "playaos-primary-foreground": "var(--playaos-color-primary-foreground, #ffffff)",
        "playaos-muted": "var(--playaos-color-muted, #f8fafc)",
        "playaos-muted-foreground": "var(--playaos-color-muted-foreground, #64748b)",
        "playaos-border": "var(--playaos-color-border, #e2e8f0)",
      },
      borderRadius: {
        "playaos-sm": "var(--playaos-radius-sm, 0.25rem)",
        "playaos-md": "var(--playaos-radius-md, 0.5rem)",
        "playaos-lg": "var(--playaos-radius-lg, 0.75rem)",
      },
    },
  },
};
