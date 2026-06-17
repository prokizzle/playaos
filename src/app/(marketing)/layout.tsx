import type { ReactNode } from "react";

import { Fraunces } from "next/font/google";

import { MarketingFooter } from "@/components/marketing/marketing-footer";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { getMarketingAppUrl } from "@/lib/marketing/app-url";

import "./marketing.css";

// Display serif for the marketing site only — scoped here so it never enters
// the shared font registry / in-app font picker.
const fraunces = Fraunces({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-fraunces",
});

export default function MarketingLayout({ children }: Readonly<{ children: ReactNode }>) {
  const appUrl = getMarketingAppUrl();

  return (
    <div className={`${fraunces.variable} playa flex min-h-screen flex-col`}>
      <MarketingHeader appUrl={appUrl} />
      <main className="flex-1">{children}</main>
      <MarketingFooter appUrl={appUrl} />
    </div>
  );
}
