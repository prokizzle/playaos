import { defineField, defineType } from "sanity";

export const applyStatus = defineType({
  name: "applyStatus",
  title: "Apply Status",
  type: "document",
  fields: [
    defineField({
      name: "content",
      title: "Content",
      type: "object",
      fields: [
        defineField({ name: "pending_title", title: "Pending Title", type: "string" }),
        defineField({ name: "pending_description", title: "Pending Description", type: "string" }),
        defineField({ name: "pending_badge", title: "Pending Badge", type: "string" }),
        defineField({ name: "invite_sent_title", title: "Invite Sent Title", type: "string" }),
        defineField({ name: "invite_sent_description", title: "Invite Sent Description", type: "string" }),
        defineField({ name: "invite_sent_badge", title: "Invite Sent Badge", type: "string" }),
        defineField({ name: "invite_help", title: "Invite Help", type: "string" }),
        defineField({ name: "interview_scheduled_title", title: "Interview Scheduled Title", type: "string" }),
        defineField({
          name: "interview_scheduled_description",
          title: "Interview Scheduled Description",
          type: "string",
        }),
        defineField({ name: "interview_scheduled_badge", title: "Interview Scheduled Badge", type: "string" }),
        defineField({ name: "interview_label", title: "Interview Label", type: "string" }),
        defineField({ name: "interviewed_title", title: "Interviewed Title", type: "string" }),
        defineField({ name: "interviewed_description", title: "Interviewed Description", type: "string" }),
        defineField({ name: "interviewed_badge", title: "Interviewed Badge", type: "string" }),
        defineField({ name: "approved_title", title: "Approved Title", type: "string" }),
        defineField({ name: "approved_description", title: "Approved Description", type: "string" }),
        defineField({ name: "approved_badge", title: "Approved Badge", type: "string" }),
        defineField({ name: "dashboard_button", title: "Dashboard Button", type: "string" }),
        defineField({ name: "rejected_title", title: "Rejected Title", type: "string" }),
        defineField({ name: "rejected_description", title: "Rejected Description", type: "string" }),
        defineField({ name: "rejected_badge", title: "Rejected Badge", type: "string" }),
        defineField({ name: "details_heading", title: "Details Heading", type: "string" }),
        defineField({ name: "applied_label", title: "Applied Label", type: "string" }),
        defineField({ name: "year_label", title: "Year Label", type: "string" }),
      ],
    }),
  ],
});
