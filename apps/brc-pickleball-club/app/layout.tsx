import type { Metadata } from "next";
import { Geist, Archivo_Black } from "next/font/google";
import { Analytics } from "@vercel/analytics/next";
import { GoogleAnalytics } from "@next/third-parties/google";
import "./globals.css";
import { Footer, Header } from "./_components/ui";
import { PostHogProvider } from "./_components/PostHogProvider";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const archivoBlack = Archivo_Black({
  variable: "--font-archivo-black",
  weight: "400",
  subsets: ["latin"],
});

const siteUrl =
  process.env.NEXT_PUBLIC_SITE_URL ??
  (process.env.VERCEL_URL
    ? `https://${process.env.VERCEL_URL}`
    : "https://brcpickleballclub.com");

const description =
  "The only regulation-size pickleball court at Burning Man 2026. Bar, shade, kitchen, generator, and about fifty burners from the West Coast pickleball scene.";

const organizationJsonLd = {
  "@context": "https://schema.org",
  "@type": "Organization",
  name: "Black Rock City Pickleball Club",
  url: siteUrl,
  logo: `${siteUrl}/logo.webp`,
  description,
  email: "info@example.org",
  sameAs: ["https://www.instagram.com/brcpickleballclub/"],
};

const eventJsonLd = {
  "@context": "https://schema.org",
  "@type": "Event",
  name: "Black Rock City Pickleball Club at Burning Man 2026",
  description:
    "A theme camp at Burning Man 2026 with a regulation-size pickleball court, pickleback bar, and full camp infrastructure for ~50 members.",
  startDate: "2026-08-30",
  endDate: "2026-09-07",
  eventStatus: "https://schema.org/EventScheduled",
  eventAttendanceMode: "https://schema.org/OfflineEventAttendanceMode",
  location: {
    "@type": "Place",
    name: "Black Rock City",
    address: {
      "@type": "PostalAddress",
      addressLocality: "Black Rock City",
      addressRegion: "NV",
      addressCountry: "US",
    },
  },
  organizer: {
    "@type": "Organization",
    name: "Black Rock City Pickleball Club",
    url: siteUrl,
  },
};

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Black Rock City Pickleball Club — Black Rock City's Pickleball Camp",
    template: "%s · Black Rock City Pickleball Club",
  },
  description,
  applicationName: "Black Rock City Pickleball Club",
  keywords: [
    "Burning Man",
    "Black Rock City Pickleball Club",
    "Black Rock City",
    "theme camp",
    "pickleball",
    "playa",
    "2026 burn",
  ],
  openGraph: {
    type: "website",
    siteName: "Black Rock City Pickleball Club",
    title: "Black Rock City Pickleball Club — Pickleball on the playa",
    description,
    url: siteUrl,
    locale: "en_US",
  },
  twitter: {
    card: "summary_large_image",
    title: "Black Rock City Pickleball Club — Pickleball on the playa",
    description,
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html
      lang="en"
      className={`${geistSans.variable} ${archivoBlack.variable} h-full antialiased`}
    >
      <body className="min-h-full flex flex-col bg-linen text-court-dark">
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(organizationJsonLd).replace(
              /</g,
              "\\u003c",
            ),
          }}
        />
        <script
          type="application/ld+json"
          dangerouslySetInnerHTML={{
            __html: JSON.stringify(eventJsonLd).replace(/</g, "\\u003c"),
          }}
        />
        <PostHogProvider>
          <Header />
          <main className="flex-1">{children}</main>
          <Footer />
        </PostHogProvider>
        <Analytics />
      </body>
      <GoogleAnalytics gaId="G-G21W5E657R" />
    </html>
  );
}
