import { defineField, defineType } from "sanity";

export const emailTemplate = defineType({
  name: "emailTemplate",
  title: "Email Template",
  type: "document",
  fields: [
    defineField({
      name: "templateId",
      title: "Template ID",
      type: "string",
      validation: (rule) => rule.required(),
    }),
    defineField({ name: "subject", title: "Subject", type: "string" }),
    defineField({ name: "preview_text", title: "Preview Text", type: "string" }),
    defineField({ name: "heading", title: "Heading", type: "string" }),
    defineField({ name: "body", title: "Body", type: "text" }),
    defineField({ name: "cta_text", title: "CTA Text", type: "string" }),
    defineField({ name: "cta_url", title: "CTA URL", type: "string" }),
    defineField({ name: "sign_off", title: "Sign Off", type: "string" }),
    defineField({ name: "sign_off_name", title: "Sign Off Name", type: "string" }),
  ],
});
