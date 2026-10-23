import { ImageIcon } from "@sanity/icons";
import { defineField, defineType } from "sanity";

export const galleryImage = defineType({
  name: "galleryImage",
  title: "Gallery photo",
  type: "document",
  icon: ImageIcon,
  description: "Photos for the gallery page. Add a caption and year so visitors can browse easily.",
  fields: [
    defineField({
      name: "image",
      title: "Photo",
      type: "image",
      options: { hotspot: true },
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "caption",
      title: "Caption",
      description: "Short label shown under the image.",
      type: "string",
    }),
    defineField({
      name: "year",
      title: "Year",
      description: "Used for filtering and grouping on the gallery.",
      type: "number",
      validation: (rule) => rule.min(2000).max(2100),
    }),
    defineField({
      name: "category",
      title: "Category",
      description: "Helps group photos by theme.",
      type: "string",
      options: {
        list: ["Camp Life", "Art", "Music", "Food", "People", "Playa"],
      },
    }),
  ],
  preview: {
    select: { title: "caption", subtitle: "year", media: "image" },
    prepare({ title, subtitle, media }) {
      return {
        title: title ?? "Untitled",
        subtitle: subtitle ? String(subtitle) : undefined,
        media,
      };
    },
  },
});
