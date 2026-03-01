import { defineField, defineType } from "sanity";

export const verify = defineType({
  name: "verify",
  title: "Verify Page",
  type: "document",
  fields: [
    defineField({
      name: "hero",
      title: "Hero",
      type: "object",
      fields: [
        defineField({ name: "title", title: "Title", type: "string" }),
        defineField({ name: "subtitle", title: "Subtitle", type: "string" }),
        defineField({ name: "input_label", title: "Input Label", type: "string" }),
        defineField({ name: "verify_button", title: "Verify Button", type: "string" }),
        defineField({ name: "verifying_button", title: "Verifying Button", type: "string" }),
        defineField({ name: "resent_message", title: "Resent Message", type: "string" }),
        defineField({ name: "no_code_text", title: "No Code Text", type: "string" }),
        defineField({ name: "resend_button", title: "Resend Button", type: "string" }),
        defineField({ name: "resending_button", title: "Resending Button", type: "string" }),
        defineField({ name: "back_link_text", title: "Back Link Text", type: "string" }),
        defineField({ name: "code_error", title: "Code Error", type: "string" }),
      ],
    }),
  ],
});
