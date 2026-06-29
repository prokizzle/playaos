import type { ReactNode } from "react";

import { Bricolage_Grotesque } from "next/font/google";

import { MarketingFooter } from "@/components/marketing/marketing-footer";
import { MarketingHeader } from "@/components/marketing/marketing-header";

import "./marketing.css";

// Display face for the marketing site only — scoped here so it never enters
// the shared font registry / in-app font picker.
const bricolage = Bricolage_Grotesque({
  subsets: ["latin"],
  display: "swap",
  variable: "--font-bricolage",
});

export default function MarketingLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div className={`${bricolage.variable} playa flex min-h-screen flex-col`}>
      <MarketingHeader />
      <main className="flex-1">{children}</main>
      <MarketingFooter />
    </div>
  );
}
