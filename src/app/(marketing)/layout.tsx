import type { ReactNode } from "react";

import { MarketingFooter } from "@/components/marketing/marketing-footer";
import { MarketingHeader } from "@/components/marketing/marketing-header";
import { getMarketingAppUrl } from "@/lib/marketing/app-url";

export default function MarketingLayout({ children }: Readonly<{ children: ReactNode }>) {
  const appUrl = getMarketingAppUrl();

  return (
    <div className="flex min-h-screen flex-col">
      <MarketingHeader appUrl={appUrl} />
      <main className="flex-1">{children}</main>
      <MarketingFooter appUrl={appUrl} />
    </div>
  );
}
