import { CogIcon } from "@sanity/icons";
import { defineField, defineType } from "sanity";

export const siteSettings = defineType({
  name: "siteSettings",
  title: "Site-wide settings",
  type: "document",
  icon: CogIcon,
  description: "Top navigation, footer, and social links used across the whole marketing site.",
  fields: [
    defineField({
      name: "navLinks",
      title: "Top navigation",
      description: "Links shown in the site header. Order matches left-to-right on the page.",
      type: "array",
      of: [
        {
          type: "object",
          fields: [
            defineField({ name: "label", title: "Label", type: "string", validation: (rule) => rule.required() }),
            defineField({ name: "href", title: "URL", type: "string", validation: (rule) => rule.required() }),
          ],
          preview: {
            select: { title: "label", subtitle: "href" },
          },
        },
      ],
    }),
    defineField({
      name: "ctaButton",
      title: "Header button",
      description: "Optional highlighted button in the navigation (e.g. “Join”).",
      type: "object",
      fields: [
        defineField({ name: "label", title: "Label", type: "string", validation: (rule) => rule.required() }),
        defineField({ name: "href", title: "URL", type: "string", validation: (rule) => rule.required() }),
      ],
    }),
    defineField({
      name: "footerText",
      title: "Footer line",
      description: "Small text at the bottom of every page (e.g. copyright).",
      type: "string",
    }),
    defineField({
      name: "socialLinks",
      title: "Social media",
      description: "Icons and links in the footer.",
      type: "array",
      of: [
        {
          type: "object",
          fields: [
            defineField({
              name: "platform",
              title: "Platform",
              type: "string",
              options: { list: ["Instagram", "Facebook", "Twitter", "YouTube", "TikTok"] },
              validation: (rule) => rule.required(),
            }),
            defineField({ name: "url", title: "URL", type: "url", validation: (rule) => rule.required() }),
          ],
          preview: {
            select: { title: "platform", subtitle: "url" },
          },
        },
      ],
    }),
  ],
});
