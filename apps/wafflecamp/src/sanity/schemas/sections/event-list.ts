import { defineField, defineType } from "sanity";

export const eventList = defineType({
  name: "eventList",
  title: "Upcoming events list",
  type: "object",
  description: "Pulls in events you added under Events — good for the home or events page.",
  fields: [defineField({ name: "heading", title: "Section heading", type: "string" })],
  preview: {
    select: { title: "heading" },
    prepare({ title }) {
      return { title: title ?? "Event List", subtitle: "Displays all events" };
    },
  },
});
