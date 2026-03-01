import { defineField, defineType } from "sanity";

export const login = defineType({
  name: "login",
  title: "Login Page",
  type: "document",
  fields: [
    defineField({
      name: "hero",
      title: "Hero",
      type: "object",
      fields: [
        defineField({ name: "brand_title", title: "Brand Title", type: "string" }),
        defineField({ name: "brand_heading", title: "Brand Heading", type: "string" }),
        defineField({ name: "brand_subtitle", title: "Brand Subtitle", type: "string" }),
        defineField({ name: "sign_in_title", title: "Sign In Title", type: "string" }),
        defineField({ name: "sign_in_subtitle", title: "Sign In Subtitle", type: "string" }),
        defineField({ name: "google_button_text", title: "Google Button Text", type: "string" }),
        defineField({ name: "apple_button_text", title: "Apple Button Text", type: "string" }),
        defineField({ name: "apple_note", title: "Apple Note", type: "string" }),
        defineField({ name: "magic_link_legend", title: "Magic Link Legend", type: "string" }),
        defineField({ name: "magic_link_helper", title: "Magic Link Helper", type: "string" }),
        defineField({ name: "magic_link_button", title: "Magic Link Button", type: "string" }),
        defineField({ name: "magic_link_sending", title: "Magic Link Sending", type: "string" }),
        defineField({ name: "password_legend", title: "Password Legend", type: "string" }),
        defineField({ name: "password_button", title: "Password Button", type: "string" }),
        defineField({ name: "password_signing_in", title: "Password Signing In", type: "string" }),
        defineField({ name: "forgot_password_link", title: "Forgot Password Link", type: "string" }),
      ],
    }),
  ],
});
