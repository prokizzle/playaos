import { defineDocuments, defineLocations, type PresentationPluginOptions } from "sanity/presentation";

export const resolve: PresentationPluginOptions["resolve"] = {
  mainDocuments: defineDocuments([
    { route: "/", filter: `_type == "landing" || _type == "siteSettings"` },
    { route: "/login", filter: `_type == "login"` },
    { route: "/auth/verify", filter: `_type == "verify"` },
    { route: "/apply/status", filter: `_type == "applyStatus"` },
  ]),
  locations: {
    siteSettings: defineLocations({
      select: { title: "Site Settings" },
      resolve: () => ({
        locations: [{ title: "Landing Page", href: "/" }],
      }),
    }),
    landing: defineLocations({
      select: { title: "hero.title" },
      resolve: (doc) => ({
        locations: [{ title: (doc?.title as string) || "Landing Page", href: "/" }],
      }),
    }),
    login: defineLocations({
      select: { title: "hero.brand_title" },
      resolve: (doc) => ({
        locations: [{ title: (doc?.title as string) || "Login Page", href: "/login" }],
      }),
    }),
    verify: defineLocations({
      select: { title: "hero.title" },
      resolve: (doc) => ({
        locations: [{ title: (doc?.title as string) || "Verify Page", href: "/auth/verify" }],
      }),
    }),
    applyStatus: defineLocations({
      select: { title: "Application Status" },
      resolve: () => ({
        locations: [{ title: "Application Status", href: "/apply/status" }],
      }),
    }),
  },
};
