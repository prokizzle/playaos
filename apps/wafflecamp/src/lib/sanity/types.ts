import type { SanityImageSource } from "@sanity/image-url";

// --- Section block types ---

export interface HeroSection {
  _type: "hero";
  _key: string;
  heading: string;
  subheading?: string;
  image?: SanityImageSource;
  ctaText?: string;
  ctaLink?: string;
}

export interface TextSection {
  _type: "textSection";
  _key: string;
  heading?: string;
  body: unknown[]; // Portable Text
}

export interface ImageGallerySection {
  _type: "imageGallery";
  _key: string;
  heading?: string;
  images: Array<{
    _key: string;
    image: SanityImageSource;
    caption?: string;
  }>;
}

export interface FeatureGridSection {
  _type: "featureGrid";
  _key: string;
  heading?: string;
  features: Array<{
    _key: string;
    title: string;
    description: string;
    icon?: string;
  }>;
}

export interface CtaBannerSection {
  _type: "ctaBanner";
  _key: string;
  heading: string;
  body?: string;
  ctaText: string;
  ctaLink: string;
}

export interface EventListSection {
  _type: "eventList";
  _key: string;
  heading?: string;
}

export type Section =
  | HeroSection
  | TextSection
  | ImageGallerySection
  | FeatureGridSection
  | CtaBannerSection
  | EventListSection;

// --- Document types ---

export interface SanitySeo {
  metaTitle?: string;
  metaDescription?: string;
  ogImage?: SanityImageSource;
}

export interface MarketingPage {
  _id: string;
  _type: "marketingPage";
  title: string;
  slug: { current: string };
  seo?: SanitySeo;
  sections: Section[];
}

export interface SiteSettings {
  _id: string;
  _type: "siteSettings";
  navLinks: Array<{
    _key: string;
    label: string;
    href: string;
  }>;
  ctaButton: {
    label: string;
    href: string;
  };
  footerText?: string;
  socialLinks?: Array<{
    _key: string;
    platform: string;
    url: string;
  }>;
}

export interface SanityEvent {
  _id: string;
  _type: "event";
  name: string;
  date: string;
  description?: string;
  image?: SanityImageSource;
}

export interface GalleryImage {
  _id: string;
  _type: "galleryImage";
  image: SanityImageSource;
  caption?: string;
  year?: number;
  category?: string;
}
