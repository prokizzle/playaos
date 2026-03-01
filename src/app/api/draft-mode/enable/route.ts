import { defineEnableDraftMode } from "next-sanity/draft-mode";

import { sanityPreviewClient } from "@/lib/sanity/client";

export const { GET } = defineEnableDraftMode({
  client: sanityPreviewClient.withConfig({ token: process.env.SANITY_API_READ_TOKEN }),
});
