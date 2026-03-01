import { defineField, defineType } from "sanity";

export const landing = defineType({
  name: "landing",
  title: "Landing Page",
  type: "document",
  fields: [
    defineField({
      name: "hero",
      title: "Hero",
      type: "object",
      fields: [
        defineField({ name: "title", title: "Title", type: "string" }),
        defineField({ name: "subtitle", title: "Subtitle", type: "string" }),
        defineField({ name: "description", title: "Description", type: "string" }),
        defineField({ name: "perk_1", title: "Perk 1", type: "string" }),
        defineField({ name: "perk_2", title: "Perk 2", type: "string" }),
        defineField({ name: "perk_3", title: "Perk 3", type: "string" }),
        defineField({ name: "apply_button_text", title: "Apply Button Text", type: "string" }),
        defineField({ name: "login_button_text", title: "Login Button Text", type: "string" }),
        defineField({ name: "status_text", title: "Status Text", type: "string" }),
        defineField({ name: "status_link_text", title: "Status Link Text", type: "string" }),
      ],
    }),
  ],
});
