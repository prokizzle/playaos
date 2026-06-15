// Shared favicon/PWA icon descriptors for every PlayaOS Next.js app.
// Each app drops the matching files into its `public/` (favicon.ico, icon-*.png,
// apple-touch-icon.png, manifest.webmanifest). Keeping one source of truth here
// prevents drift when a new icon size is added.

export const APP_ICONS = {
  icon: [
    { url: "/favicon.ico", sizes: "any", rel: "icon" },
    { url: "/favicon-16.png", sizes: "16x16", type: "image/png" },
    { url: "/favicon-32.png", sizes: "32x32", type: "image/png" },
    { url: "/icon-120.png", sizes: "120x120", type: "image/png" },
    { url: "/icon-192.png", sizes: "192x192", type: "image/png" },
    { url: "/icon-512.png", sizes: "512x512", type: "image/png" },
  ],
  apple: [{ url: "/apple-touch-icon.png", sizes: "180x180", type: "image/png" }],
};

export const APP_MANIFEST_PATH = "/manifest.webmanifest";
