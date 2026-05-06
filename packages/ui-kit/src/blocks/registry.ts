import { type BlockFromRegistry, defineRegistry } from "@playaos/ui-default";

import { ctaBlock } from "./cta-block.js";
import { featureGridBlock } from "./feature-grid-block.js";
import { heroBlock } from "./hero-block.js";

/**
 * Default marketing block registry — Hero, FeatureGrid, CTA. Sealed at
 * module load via `defineRegistry()`; consumers building custom
 * registries can extend it via spread or compose their own.
 */
export const marketingRegistry = defineRegistry({
  hero: heroBlock,
  featureGrid: featureGridBlock,
  cta: ctaBlock,
});

export type MarketingBlock = BlockFromRegistry<typeof marketingRegistry>;
