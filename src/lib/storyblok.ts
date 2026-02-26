import { apiPlugin, storyblokInit } from "@storyblok/react/rsc";

let apiAccessor: ReturnType<typeof storyblokInit> | null = null;

export const getStoryblokApi = () => {
  if (!apiAccessor) {
    apiAccessor = storyblokInit({
      accessToken: process.env.NEXT_PUBLIC_STORYBLOK_CONTENT_API_ACCESS_TOKEN,
      use: [apiPlugin],
      apiOptions: {
        region: (process.env.NEXT_PUBLIC_STORYBLOK_REGION as "eu" | "us" | "ca" | "ap") || "eu",
      },
    });
  }

  return apiAccessor();
};
