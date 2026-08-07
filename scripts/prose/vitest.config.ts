import { defineConfig, mergeConfig } from "vitest/config";

import root from "../../vitest.config";

/**
 * Renders the policy pages so a prose linter can read them (PLA-1051).
 *
 * The legal copy lives in TSX, so pointing Vale at the source would lint JSX attributes and
 * class names alongside the sentences. Rendering to markdown first gives it prose.
 *
 * A separate config because the renderer must NOT run during a normal `pnpm test` — it writes
 * files as its whole purpose. Naming it `.tsx` rather than `.test.tsx` keeps it out of the root
 * glob; this config opts it back in explicitly.
 */
export default mergeConfig(
  root,
  defineConfig({
    test: {
      include: ["scripts/prose/render-policies.tsx"],
      // The root config excludes nothing relevant here, but be explicit: this run is one file.
      exclude: [],
    },
  }),
);
