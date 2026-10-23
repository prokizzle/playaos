import { DocumentTextIcon } from "@sanity/icons";
import { defineField, defineType } from "sanity";

export const marketingPage = defineType({
  name: "marketingPage",
  title: "Page",
  type: "document",
  icon: DocumentTextIcon,
  description: "A page on the marketing site (home, about, events, etc.). Add sections below to build the layout.",
  groups: [
    { name: "content", title: "Page content", default: true },
    { name: "seo", title: "Search & social" },
  ],
  fields: [
    defineField({
      name: "title",
      title: "Page name",
      description: "Internal name — shown in the list and browser tab unless you override SEO below.",
      type: "string",
      group: "content",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "slug",
      title: "Web address",
      description: 'Short segment in the URL. Use "home" for the homepage. Examples: about, events, join.',
      type: "slug",
      group: "content",
      options: { source: "title", maxLength: 96 },
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "sections",
      title: "Page sections",
      description: "Build the page from top to bottom. Drag the ⋮ handle to reorder sections.",
      type: "array",
      group: "content",
      of: [
        { type: "hero" },
        { type: "textSection" },
        { type: "imageGallery" },
        { type: "featureGrid" },
        { type: "ctaBanner" },
        { type: "eventList" },
      ],
    }),
    defineField({
      name: "seo",
      title: "SEO & sharing",
      description: "How this page appears in Google and when shared on social apps.",
      type: "object",
      group: "seo",
      fields: [
        defineField({
          name: "metaTitle",
          title: "Search result title",
          description: "Optional. If empty, the page name is used.",
          type: "string",
        }),
        defineField({
          name: "metaDescription",
          title: "Search result description",
          description: "Short summary for Google — aim for one or two sentences.",
          type: "text",
          rows: 3,
        }),
        defineField({
          name: "ogImage",
          title: "Social share image",
          description: "Image when the link is shared (Slack, Messages, Facebook, etc.).",
          type: "image",
        }),
      ],
    }),
  ],
  preview: {
    select: { title: "title", slug: "slug.current" },
    prepare({ title, slug }) {
      const path = slug === "home" || slug === "" ? "/" : `/${slug ?? ""}`;
      return { title: title ?? "Untitled page", subtitle: path };
    },
  },
});
