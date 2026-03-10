import type { Metadata } from "next";

import { MarketingPage } from "../(app)/(external)/marketing-page";

const MARKETING_TITLE = "PlayaOS — The operating system for Burning Man theme camps";
const MARKETING_DESCRIPTION =
  "Applications, dues, shifts, logistics, documents — one platform so camp leads can stop wrangling spreadsheets and start building community.";

export const metadata: Metadata = {
  title: MARKETING_TITLE,
  description: MARKETING_DESCRIPTION,
  openGraph: {
    title: MARKETING_TITLE,
    description: MARKETING_DESCRIPTION,
    siteName: "PlayaOS",
    locale: "en_US",
    type: "website",
    images: [{ url: "/marketing/og-playaos.png", width: 1200, height: 630 }],
  },
  twitter: {
    card: "summary_large_image",
    title: MARKETING_TITLE,
    description: MARKETING_DESCRIPTION,
  },
};

export default function Page() {
  return <MarketingPage />;
}
