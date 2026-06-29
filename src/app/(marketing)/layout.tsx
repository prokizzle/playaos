import type { ReactNode } from "react";

import { Bricolage_Grotesque } from "next/font/google";

import { MarketingFooter } from "@/components/marketing/marketing-footer";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { getMarketingAppUrl } from "@/lib/marketing/app-url";

import "./marketing.css";

// Display face for the marketing site only — scoped here so it never enters
// the shared font registry / in-app font picker.
const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-bricolage",
});

export default function MarketingLayout({ children }: Readonly<{ children: ReactNode }>) {
  const appUrl = getMarketingAppUrl();

  return (
    <div className={`${bricolage.variable} playa flex min-h-screen flex-col`}>
      <MarketingHeader appUrl={appUrl} />
      <main className="flex-1">{children}</main>
      <MarketingFooter appUrl={appUrl} />
    </div>
  );
}
