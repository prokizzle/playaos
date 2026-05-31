import type { Metadata } from "next";
import "./globals.css";

export const metadata: Metadata = {
  title: "PlayaOS Status",
  description: "Service health and status dashboard",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="light">
      <body className="min-h-screen bg-base-200">{children}</body>
    </html>
  );
}
