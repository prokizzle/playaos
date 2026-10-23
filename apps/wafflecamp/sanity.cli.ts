import { defineCliConfig } from "sanity/cli";

import { SANITY_DATASET_DEFAULT, SANITY_PROJECT_ID } from "./src/sanity/project";

export default defineCliConfig({
  api: {
    projectId: SANITY_PROJECT_ID,
    dataset: process.env.NEXT_PUBLIC_SANITY_DATASET?.trim() || SANITY_DATASET_DEFAULT,
  },
  /** Sanity-hosted Studio (`pnpm sanity:deploy`); avoids prompting on subsequent deploys. */
  deployment: {
    appId: "c24vtlkxy0k6cyqdpoh69ee7",
  },
});
