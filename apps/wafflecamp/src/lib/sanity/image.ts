import { createImageUrlBuilder, type SanityImageSource } from "@sanity/image-url";

import { sanityConfig } from "./env";

const builder = createImageUrlBuilder({
  projectId: sanityConfig.projectId,
  dataset: sanityConfig.dataset,
});

export function urlFor(source: SanityImageSource | null | undefined) {
  if (!source) {
    // Return a builder with a transparent 1×1 pixel placeholder so callers don't crash
    return builder.image("image-placeholder-1x1-png");
  }
  return builder.image(source);
}
