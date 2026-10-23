import { defineField, defineType } from "sanity";

export const textSection = defineType({
  name: "textSection",
  title: "Text block",
  type: "object",
  description: "Heading plus rich text — good for stories and policies.",
  fields: [
    defineField({ name: "heading", title: "Section heading", type: "string" }),
    defineField({
      name: "body",
      title: "Text",
      description: "Use bold, lists, and links as needed.",
      type: "array",
      of: [{ type: "block" }],
    }),
  ],
  preview: {
    select: { title: "heading" },
    prepare({ title }) {
      return { title: title ?? "Text", subtitle: "Text block" };
    },
  },
});
