import { Fraunces, Hanken_Grotesk } from "next/font/google";

import { APP_ICONS, APP_MANIFEST_PATH } from "@playa-os/shared";
import type { Metadata } from "next";

import "./globals.css";

// Distinctive "Playa Light" pairing: Fraunces (warm, optical-serif display) for
// headings/wordmark, Hanken Grotesk (clean, humanist) for body + form fields.
// Exposed as CSS vars so globals.css and the shared form can reference them.
const display = Fraunces({
  subsets: ["latin"],
  weight: ["400", "500", "600"],
  variable: "--font-display",
  display: "swap",
});

const body = Hanken_Grotesk({
  subsets: ["latin"],
  weight: ["400", "500", "600", "700"],
  variable: "--font-body",
  display: "swap",
});

export const metadata: Metadata = {
  title: "PlayaOS Sign in",
  description: "Sign in to your PlayaOS camp.",
  manifest: APP_MANIFEST_PATH,
  icons: APP_ICONS,
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="blackrock" className={`${display.variable} ${body.variable}`}>
      <body className="auth-canvas min-h-screen">{children}</body>
    </html>
  );
}
