import { defineDocuments, defineLocations } from "sanity/presentation";

/**
 * Maps marketing pages to site routes for Presentation (preview iframe + “used on” links).
 * Home uses slug `home` at `/`; other pages use `/{slug.current}`.
 */
export const presentationLocations = {
  marketingPage: defineLocations({
    select: { title: "title", slug: "slug.current" },
    resolve: (doc) => {
      const title = doc?.title as string | undefined;
      const slug = doc?.slug as string | undefined;
      if (!slug) {
        return { locations: [] };
      }
      const href = slug === "home" ? "/" : `/${slug}`;
      return {
        locations: [{ title: title ?? "Page", href }],
      };
    },
  }),
};

export const presentationMainDocuments = defineDocuments([
  {
    route: "/",
    filter: `_type == "marketingPage" && slug.current == "home"`,
  },
  {
    route: "/:slug",
    filter: `_type == "marketingPage" && slug.current == $slug`,
    params: ({ params }) => ({ slug: params.slug }),
  },
]);
