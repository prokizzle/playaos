import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "PlayaOS Portal",
  description: "Camp management portal",
};

/**
 * Root layout for the Portal app ({slug}.playaos.app).
 * Camp-branded shell — org theming will be resolved via API based on subdomain.
 */
export default function RootLayout({ children }: { children: React.ReactNode }) {
  // TODO: Fetch org branding (name, theme, logo) from API using org context
  return (
    <html lang="en" data-theme="light">
      <body className="min-h-screen bg-base-200">{children}</body>
    </html>
  );
}
