import { CalendarIcon } from "@sanity/icons";
import { defineField, defineType } from "sanity";

export const event = defineType({
  name: "event",
  title: "Event",
  type: "document",
  icon: CalendarIcon,
  description: "Shows up on the events page and in any “Event list” section on your pages.",
  fields: [
    defineField({
      name: "name",
      title: "Event title",
      type: "string",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "date",
      title: "When",
      description: "Day of the event.",
      type: "date",
      validation: (rule) => rule.required(),
    }),
    defineField({
      name: "description",
      title: "Details",
      description: "What people should know — optional.",
      type: "text",
      rows: 4,
    }),
    defineField({
      name: "image",
      title: "Photo",
      description: "Optional image for the event card.",
      type: "image",
      options: { hotspot: true },
    }),
  ],
  orderings: [
    {
      title: "Date (newest)",
      name: "dateDesc",
      by: [{ field: "date", direction: "desc" }],
    },
  ],
  preview: {
    select: { title: "name", subtitle: "date", media: "image" },
  },
});
