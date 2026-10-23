import type { SchemaTypeDefinition } from "sanity";

import { event } from "./event";
import { galleryImage } from "./gallery-image";
import { marketingPage } from "./marketing-page";
import { ctaBanner } from "./sections/cta-banner";
import { eventList } from "./sections/event-list";
import { featureGrid } from "./sections/feature-grid";
import { hero } from "./sections/hero";
import { imageGallery } from "./sections/image-gallery";
import { textSection } from "./sections/text-section";
import { siteSettings } from "./site-settings";

export const schemaTypes: SchemaTypeDefinition[] = [
  // Documents
  marketingPage,
  siteSettings,
  event,
  galleryImage,
  // Section blocks
  hero,
  textSection,
  imageGallery,
  featureGrid,
  ctaBanner,
  eventList,
];
