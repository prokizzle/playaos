import { defineField, defineType } from "sanity";

export const emailBase = defineType({
  name: "emailBase",
  title: "Email Base",
  type: "document",
  fields: [
    defineField({ name: "logo_image", title: "Logo Image URL", type: "string" }),
    defineField({ name: "logo_text", title: "Logo Text", type: "string" }),
    defineField({ name: "footer_text", title: "Footer Text", type: "string" }),
    defineField({ name: "footer_url", title: "Footer URL", type: "string" }),
    defineField({ name: "footer_url_text", title: "Footer URL Text", type: "string" }),
    defineField({ name: "noreply_text", title: "No-Reply Text", type: "string" }),
    defineField({ name: "contact_email", title: "Contact Email", type: "string" }),
  ],
});
