import { ClerkProvider } from "@clerk/nextjs";
import type { Metadata } from "next";

import "./globals.css";

export const metadata: Metadata = {
  title: "PlayaOS Sign in",
  description: "Sign in to your PlayaOS camp.",
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="en" data-theme="blackrock">
      <body className="min-h-screen bg-base-200">
        <ClerkProvider>{children}</ClerkProvider>
      </body>
    </html>
  );
}
