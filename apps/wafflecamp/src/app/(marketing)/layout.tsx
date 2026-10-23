import type { ReactNode } from "react";

import { notFound } from "next/navigation";

import { isMarketingSiteEnabled } from "@/lib/sanity/feature-flag";

import { MarketingSiteShell } from "./components/marketing-site-shell";

/** Marketing nav must reflect auth from validated user — avoid getSession() in RSC (can miss valid cookies). */
export const dynamic = "force-dynamic";

export default async function MarketingLayout({ children }: { children: ReactNode }) {
  if (!isMarketingSiteEnabled()) {
    notFound();
  }

  return <MarketingSiteShell>{children}</MarketingSiteShell>;
}
