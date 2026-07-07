import { describe, expect, it } from "vitest";
import { buildSesEmailRequestBody, isEmailLoggable } from "./email-send";

const payload = {
  to: "member@example.com",
  subject: "Welcome",
  html: "<p>Hello</p>",
  from: "Camp <hello@example.com>",
  replyTo: "replies@example.com",
};

describe("isEmailLoggable", () => {
  it("requires both orgId and emailType so SES events can be correlated to an email_logs row", () => {
    expect(isEmailLoggable({ orgId: "org-1", emailType: "welcome" })).toBe(true);

    expect(isEmailLoggable({ orgId: "", emailType: "welcome" })).toBe(false);
    expect(isEmailLoggable({ orgId: "org-1", emailType: "" })).toBe(false);
    expect(isEmailLoggable({ orgId: undefined, emailType: "welcome" })).toBe(false);
    expect(isEmailLoggable({ orgId: "org-1", emailType: undefined })).toBe(false);
  });
});

describe("buildSesEmailRequestBody", () => {
  it("attaches the SES configuration set for loggable emails", () => {
    expect(
      buildSesEmailRequestBody(payload, {
        attachConfigSet: true,
        configurationSet: "playaos-events",
      }),
    ).toMatchObject({
      FromEmailAddress: "Camp <hello@example.com>",
      Destination: { ToAddresses: ["member@example.com"] },
      ReplyToAddresses: ["replies@example.com"],
      ConfigurationSetName: "playaos-events",
    });
  });

  it("omits the SES configuration set for emails that are not loggable", () => {
    const body = buildSesEmailRequestBody(payload, {
      attachConfigSet: false,
      configurationSet: "playaos-events",
    });

    expect(body).not.toHaveProperty("ConfigurationSetName");
  });
});
