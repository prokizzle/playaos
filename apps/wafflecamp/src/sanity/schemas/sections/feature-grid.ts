import { defineField, defineType } from "sanity";

export const featureGrid = defineType({
  name: "featureGrid",
  title: "Icon grid",
  type: "object",
  description: "A row of small cards with title, text, and an emoji icon.",
  fields: [
    defineField({ name: "heading", title: "Section heading", type: "string" }),
    defineField({
      name: "features",
      title: "Items",
      type: "array",
      of: [
        {
          type: "object",
          fields: [
            defineField({ name: "title", title: "Title", type: "string", validation: (rule) => rule.required() }),
            defineField({ name: "description", title: "Description", type: "text", rows: 3 }),
            defineField({
              name: "icon",
              title: "Emoji",
              description: "One emoji to represent this item.",
              type: "string",
            }),
          ],
          preview: {
            select: { title: "title", subtitle: "description" },
          },
        },
      ],
    }),
  ],
  preview: {
    select: { title: "heading" },
    prepare({ title }) {
      return { title: title ?? "Icon grid", subtitle: "Icon grid" };
    },
  },
});
