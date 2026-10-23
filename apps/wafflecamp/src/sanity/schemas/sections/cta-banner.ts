import { defineField, defineType } from "sanity";

export const ctaBanner = defineType({
  name: "ctaBanner",
  title: "Call-to-action strip",
  type: "object",
  description: "Highlighted band with message and a single button (e.g. sign up or learn more).",
  fields: [
    defineField({ name: "heading", title: "Headline", type: "string", validation: (rule) => rule.required() }),
    defineField({ name: "body", title: "Supporting text", type: "text", rows: 3 }),
    defineField({ name: "ctaText", title: "Button label", type: "string", validation: (rule) => rule.required() }),
    defineField({ name: "ctaLink", title: "Button link", type: "string", validation: (rule) => rule.required() }),
  ],
  preview: {
    select: { title: "heading" },
    prepare({ title }) {
      return { title: title ?? "Call to action", subtitle: "Call-to-action strip" };
    },
  },
});
