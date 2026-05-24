import type { Metadata } from "next";

const OG_IMAGE = { url: "/marketing/og-playaos.png", width: 1200, height: 630 };

export function marketingMetadata(title: string, description: string): Metadata {
  return {
    title,
    description,
    openGraph: {
      title,
      description,
      siteName: "PlayaOS",
      locale: "en_US",
      type: "website",
      images: [{ ...OG_IMAGE, alt: title }],
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: [OG_IMAGE.url],
    },
  };
}
