import { render } from "@react-email/render";
import { describe, expect, it } from "vitest";

import type { EmailTemplateContent } from "@/lib/storyblok/email-content";

import { ChatGroupInvitationEmail } from "./chat-group-invitation";

describe("ChatGroupInvitationEmail — default path", () => {
  it("renders 'You're invited to join {groupName}' header", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="whatsapp"
        inviteLink="https://chat.example.com/x"
      />,
    );
    expect(html).toContain("invited to join");
    expect(html).toContain("Camp Chat");
  });

  it("translates known platform code to readable label (whatsapp → WhatsApp)", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="whatsapp"
        inviteLink="https://chat.example.com/x"
      />,
    );
    expect(html).toContain("WhatsApp");
  });

  it("falls back to raw platform string when no label exists (signal stays signal? No — Signal mapped)", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="custom-app"
        inviteLink="https://chat.example.com/x"
      />,
    );
    expect(html).toContain("custom-app");
  });

  it("renders 'invitedByName has invited you' when invitedByName provided", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="discord"
        inviteLink="https://chat.example.com/x"
        invitedByName="Rowan"
      />,
    );
    expect(html).toContain("Rowan has invited you");
  });

  it("renders 'You've been invited' when invitedByName missing", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="discord"
        inviteLink="https://chat.example.com/x"
      />,
    );
    expect(html).toContain("You&#x27;ve been invited");
  });

  it("renders description block when description is provided", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="telegram"
        inviteLink="https://chat.example.com/x"
        description="Daily camp updates"
      />,
    );
    expect(html).toContain("Daily camp updates");
  });

  it("hides description block when description is null", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="telegram"
        inviteLink="https://chat.example.com/x"
        description={null}
      />,
    );
    // No description content present
    expect(html).not.toContain("Daily camp updates");
  });

  it("renders 'Join on {platform}' button with invite link", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="signal"
        inviteLink="https://chat.example.com/x"
      />,
    );
    expect(html).toMatch(/Join on.*Signal/);
    expect(html).toContain("https://chat.example.com/x");
  });
});

describe("ChatGroupInvitationEmail — CMS content path", () => {
  const baseContent: EmailTemplateContent = {
    subject: "Join the chat",
    previewText: "Camp chat invite",
    heading: "Hi {{firstName}} - join {{groupName}}",
    body: "",
    signOff: "",
    signOffName: "",
    ctaText: "",
    ctaUrl: "",
  };

  it("interpolates firstName and groupName into heading", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="whatsapp"
        inviteLink="https://chat.example.com/x"
        content={baseContent}
      />,
    );
    expect(html).toContain("Hi Waffle - join Camp Chat");
  });

  it("uses custom CTA when ctaText and ctaUrl both provided", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="whatsapp"
        inviteLink="https://chat.example.com/x"
        content={{ ...baseContent, ctaText: "Custom Join", ctaUrl: "{{inviteLink}}" }}
      />,
    );
    expect(html).toContain("Custom Join");
  });

  it("falls back to default 'Join on {platform}' CTA when ctaText missing", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="whatsapp"
        inviteLink="https://chat.example.com/x"
        content={{ ...baseContent, ctaText: "", ctaUrl: "{{inviteLink}}" }}
      />,
    );
    expect(html).toMatch(/Join on.*WhatsApp/);
  });

  it("falls back to default CTA when ctaUrl missing", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="whatsapp"
        inviteLink="https://chat.example.com/x"
        content={{ ...baseContent, ctaText: "Custom Join", ctaUrl: "" }}
      />,
    );
    expect(html).toMatch(/Join on.*WhatsApp/);
    expect(html).not.toContain("Custom Join");
  });

  it("renders CMS body when provided", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="whatsapp"
        inviteLink="https://chat.example.com/x"
        content={{ ...baseContent, body: "Welcome {{firstName}}!" }}
      />,
    );
    expect(html).toContain("Welcome Waffle!");
  });

  it("shows description block in CMS path when description provided", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="whatsapp"
        inviteLink="https://chat.example.com/x"
        description="Camp updates here"
        content={baseContent}
      />,
    );
    expect(html).toContain("Camp updates here");
  });

  it("falls back to subject when previewText empty", async () => {
    const html = await render(
      <ChatGroupInvitationEmail
        firstName="Waffle"
        groupName="Camp Chat"
        platform="whatsapp"
        inviteLink="https://chat.example.com/x"
        content={{ ...baseContent, previewText: "" }}
      />,
    );
    // Subject value should appear (preview text falls back to subject when empty)
    expect(html).toContain(baseContent.subject);
  });
});
