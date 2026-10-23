import { defineField, defineType } from "sanity";

export const hero = defineType({
  name: "hero",
  title: "Large banner (hero)",
  type: "object",
  description: "Big top-of-page area with headline, optional image, and optional button.",
  fields: [
    defineField({
      name: "heading",
      title: "Headline",
      type: "string",
      validation: (rule) => rule.required(),
    }),
    defineField({ name: "subheading", title: "Supporting line", type: "string" }),
    defineField({
      name: "image",
      title: "Background image",
      type: "image",
      options: { hotspot: true },
    }),
    defineField({
      name: "ctaText",
      title: "Button label",
      description: "Leave blank to hide the button.",
      type: "string",
    }),
    defineField({
      name: "ctaLink",
      title: "Button link",
      description: "Where the button goes (same site or full URL).",
      type: "string",
    }),
  ],
  preview: {
    select: { title: "heading" },
    prepare({ title }) {
      return { title: title ?? "Banner", subtitle: "Large banner" };
    },
  },
});
