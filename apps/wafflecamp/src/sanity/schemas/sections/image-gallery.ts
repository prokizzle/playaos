import { defineField, defineType } from "sanity";

export const imageGallery = defineType({
  name: "imageGallery",
  title: "Photo grid",
  type: "object",
  description: "A set of images with captions on this page (not the same as the main Gallery page).",
  fields: [
    defineField({ name: "heading", title: "Section heading", type: "string" }),
    defineField({
      name: "images",
      title: "Images",
      type: "array",
      of: [
        {
          type: "object",
          fields: [
            defineField({ name: "image", title: "Image", type: "image", options: { hotspot: true } }),
            defineField({ name: "caption", title: "Caption", type: "string" }),
          ],
          preview: {
            select: { title: "caption", media: "image" },
          },
        },
      ],
    }),
  ],
  preview: {
    select: { title: "heading" },
    prepare({ title }) {
      return { title: title ?? "Photo grid", subtitle: "Photo grid" };
    },
  },
});
