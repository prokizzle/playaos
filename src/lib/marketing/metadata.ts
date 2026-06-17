import type { Metadata } from "next";

const OG_IMAGE = { url: "/marketing/og-playaos.png", width: 1200, height: 630 };

export function marketingMetadata(title: string, description: string): Metadata {
  // The root layout applies a `%s | PlayaOS` template to the document title, so
  // `title` stays brand-free. Social cards don't get the template, so brand them here.
  const brandedTitle = `${title} | PlayaOS`;

  return {
    title,
    description,
    openGraph: {
      title: brandedTitle,
      description,
      siteName: "PlayaOS",
      locale: "en_US",
      type: "website",
      images: [{ ...OG_IMAGE, alt: brandedTitle }],
    },
    twitter: {
      card: "summary_large_image",
      title: brandedTitle,
      description,
      images: [OG_IMAGE.url],
    },
  };
}
