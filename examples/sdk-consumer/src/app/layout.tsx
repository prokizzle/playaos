import type { ReactNode } from "react";

import type { Metadata } from "next";

import "./globals.css";

import { Providers } from "./providers";

export const metadata: Metadata = {
  title: "PlayaOS SDK Example",
  description: "Standalone Vercel example for the @playaos/sdk drop-in components.",
};

const apiKey = process.env.NEXT_PUBLIC_PLAYAOS_API_KEY;
const organization = process.env.NEXT_PUBLIC_PLAYAOS_ORG;

export default function RootLayout({ children }: { children: ReactNode }) {
  if (!apiKey || !organization) {
    return (
      <html lang="en">
        <body>
          <main style={{ maxWidth: 560, margin: "80px auto", padding: "0 24px" }}>
            <h1 style={{ fontSize: 22, fontWeight: 700, marginBottom: 8 }}>Missing environment variables</h1>
            <p style={{ color: "#555", marginBottom: 24 }}>
              This example requires two public environment variables. Add them to a <code>.env.local</code> file (local
              dev) or your Vercel project settings (deployed).
            </p>
            <pre
              style={{
                background: "#f3f4f6",
                borderRadius: 8,
                padding: "16px 20px",
                fontSize: 14,
                lineHeight: 1.6,
                overflowX: "auto",
              }}
            >
              {`NEXT_PUBLIC_PLAYAOS_API_KEY=pk_live_…\nNEXT_PUBLIC_PLAYAOS_ORG=your-camp-slug`}
            </pre>
            <p style={{ color: "#555", marginTop: 20, fontSize: 14 }}>
              Obtain your API key from the PlayaOS admin portal under{" "}
              <strong>Settings → Integrations → API Keys</strong>.
            </p>
          </main>
        </body>
      </html>
    );
  }

  return (
    <html lang="en">
      <body>
        <Providers apiKey={apiKey} organization={organization}>
          {children}
        </Providers>
      </body>
    </html>
  );
}
