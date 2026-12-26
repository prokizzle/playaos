import { render } from "@react-email/render";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ApplicationReceivedEmail } from "./application-received";
import { ApplicationStatusEmail } from "./application-status";
import { BaseTemplate } from "./base-template";
import { BroadcastEmail } from "./broadcast";
import { BulkImportWelcomeEmail } from "./bulk-import-welcome";
import { ChatGroupInvitationEmail } from "./chat-group-invitation";
import { DocumentReminderEmail } from "./document-reminder";
import { DonationThanksEmail } from "./donation-thanks";
import { InterviewCancellationEmail } from "./interview-cancellation";
import { InterviewConfirmationEmail } from "./interview-confirmation";
import { InterviewReplyForwardEmail } from "./interview-reply-forward";
import { InterviewerAssignedEmail } from "./interviewer-assigned";
import { KitchenBriefingEmail } from "./kitchen-briefing";
import { MeetingInvitationEmail } from "./meeting-invitation";
import { MemberChangeNotificationEmail } from "./member-change-notification";
import { NewApplicantNotificationEmail } from "./new-applicant-notification";
import { OnboardingReminderEmail } from "./onboarding-reminder";
import { PaymentConfirmationEmail } from "./payment-confirmation";
import { PaymentReminderEmail } from "./payment-reminder";
import { ShelterJoinRequestEmail } from "./ShelterJoinRequestEmail";
import { ShelterPayerRequestEmail } from "./ShelterPayerRequestEmail";
import { ShiftAssignmentNotificationEmail } from "./shift-assignment-notification";
import { ShiftReminderEmail } from "./shift-reminder";
import { TicketInviteEmail } from "./ticket-invite";
import { TravelDateNudgeEmail } from "./travel-date-nudge";

// ---------------------------------------------------------------------------
// BaseTemplate
// ---------------------------------------------------------------------------

describe("BaseTemplate", () => {
  it("renders logoText when no logoImage is provided (default branch)", async () => {
    const html = await render(
      <BaseTemplate preview="Preview text">
        <p>Body content</p>
      </BaseTemplate>,
    );
    expect(html).toContain("Waffles");
    expect(html).toContain("Preview text");
  });

  it("renders logoImage when baseContent provides one (lines 24-25)", async () => {
    const baseContent = {
      logoImage: "https://example.com/logo.png",
      logoText: "My Camp",
      footerText: "Footer here",
      footerUrl: "https://example.com",
      footerUrlText: "Visit us",
      noreplyText: "Do not reply to this email.",
      contactEmail: "info@example.com",
    };
    const html = await render(
      <BaseTemplate preview="Test" baseContent={baseContent}>
        <p>Content</p>
      </BaseTemplate>,
    );
    expect(html).toContain("https://example.com/logo.png");
  });

  it("renders unsubscribe link when baseContent provides unsubscribeUrl (lines 38-44)", async () => {
    const baseContent = {
      logoImage: "",
      logoText: "My Camp",
      footerText: "Footer",
      footerUrl: "https://example.com",
      footerUrlText: "Visit",
      noreplyText: "No reply.",
      contactEmail: "info@example.com",
      unsubscribeUrl: "https://example.com/unsubscribe",
    };
    const html = await render(
      <BaseTemplate preview="Test" baseContent={baseContent}>
        <p>Content</p>
      </BaseTemplate>,
    );
    expect(html).toContain("https://example.com/unsubscribe");
    expect(html).toContain("Unsubscribe");
  });
});

// ---------------------------------------------------------------------------
// ChatGroupInvitationEmail
// ---------------------------------------------------------------------------

describe("ChatGroupInvitationEmail", () => {
  const baseProps = {
    firstName: "Alice",
    groupName: "Camp Discord",
    platform: "discord",
    inviteLink: "https://discord.gg/abc123",
  };

  it("renders default (no content) variant with group name and platform label", async () => {
    const html = await render(<ChatGroupInvitationEmail {...baseProps} />);
    expect(html).toContain("Camp Discord");
    expect(html).toContain("Discord");
    expect(html).toContain("https://discord.gg/abc123");
  });

  it("renders invitedByName when provided", async () => {
    const html = await render(<ChatGroupInvitationEmail {...baseProps} invitedByName="Bob" />);
    expect(html).toContain("Bob");
  });

  it("renders description block when provided", async () => {
    const html = await render(<ChatGroupInvitationEmail {...baseProps} description="Great community!" />);
    expect(html).toContain("Great community!");
  });

  it("uses unknown platform name as-is", async () => {
    const html = await render(<ChatGroupInvitationEmail {...baseProps} platform="matrix" />);
    expect(html).toContain("matrix");
  });

  it("renders CMS content variant when content is provided", async () => {
    const content = {
      subject: "Join the group",
      previewText: "You've been invited",
      heading: "Welcome to {{groupName}}",
      body: "Hi {{firstName}}! Join us on {{platform}}.",
      ctaText: "Join now",
      ctaUrl: "{{inviteLink}}",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<ChatGroupInvitationEmail {...baseProps} content={content} />);
    expect(html).toContain("Welcome to Camp Discord");
    expect(html).toContain("Join now");
  });

  it("renders CMS content without ctaText/ctaUrl falls back to default button", async () => {
    const content = {
      subject: "Join the group",
      previewText: "",
      heading: "Welcome",
      body: "Join us!",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<ChatGroupInvitationEmail {...baseProps} content={content} />);
    // Falls back to the default invite button
    expect(html).toContain("https://discord.gg/abc123");
  });

  it("renders CMS variant with empty body (null branch) and description truthy (true branch)", async () => {
    // line 56: content.body ? ... : null — null branch when body is empty
    // line 57: description && (...) — true branch when description provided inside CMS block
    const content = {
      subject: "Join the group",
      previewText: "You're invited",
      heading: "Welcome to {{groupName}}",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(
      <ChatGroupInvitationEmail {...baseProps} content={content} description="A great community for campers." />,
    );
    expect(html).toContain("A great community for campers.");
    expect(html).toContain("Welcome to Camp Discord");
  });
});

// ---------------------------------------------------------------------------
// InterviewerAssignedEmail
// ---------------------------------------------------------------------------

describe("InterviewerAssignedEmail", () => {
  const baseProps = {
    interviewerFirstName: "Carol",
    applicantName: "Dave Smith",
    applicationUrl: "https://app.example.com/applications/123",
  };

  it("renders with default content (no content prop)", async () => {
    const html = await render(<InterviewerAssignedEmail {...baseProps} />);
    expect(html).toContain("Dave Smith");
    expect(html).toContain("Carol");
    expect(html).toContain("https://app.example.com/applications/123");
  });

  it("renders with CMS content override", async () => {
    const content = {
      subject: "Interview assigned",
      previewText: "You have an assignment",
      heading: "Review: {{applicantName}}",
      body: "Hi {{interviewerFirstName}}, please review {{applicantName}}.",
      ctaText: "Open Application",
      ctaUrl: "{{applicationUrl}}",
      signOff: "Thanks",
      signOffName: "Admin",
    };
    const html = await render(<InterviewerAssignedEmail {...baseProps} content={content} />);
    expect(html).toContain("Review: Dave Smith");
    expect(html).toContain("Open Application");
  });

  it("falls back to subject when previewText is empty (line 41 || branch)", async () => {
    const content = {
      subject: "Interview Assigned Fallback",
      previewText: "",
      heading: "Your interview",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<InterviewerAssignedEmail {...baseProps} content={content} />);
    expect(html).toContain("Interview Assigned Fallback");
  });
});

// ---------------------------------------------------------------------------
// ShiftReminderEmail
// ---------------------------------------------------------------------------

describe("ShiftReminderEmail", () => {
  const baseProps = {
    firstName: "Eve",
    shiftType: "Waffle Shift",
    shiftDate: "Saturday, March 15",
    startTime: "8:00 AM",
    endTime: "10:00 AM",
  };

  it("renders default variant with shift details", async () => {
    const html = await render(<ShiftReminderEmail {...baseProps} />);
    expect(html).toContain("Eve");
    expect(html).toContain("Waffle Shift");
    expect(html).toContain("Saturday, March 15");
    expect(html).toContain("8:00 AM");
  });

  it("renders location when provided in default variant", async () => {
    const html = await render(<ShiftReminderEmail {...baseProps} location="Kitchen Area" />);
    expect(html).toContain("Kitchen Area");
  });

  it("renders CMS content variant when content is provided", async () => {
    const content = {
      subject: "Shift reminder",
      previewText: "Your shift is tomorrow",
      heading: "Reminder: {{shiftType}}",
      body: "Hi {{firstName}}, your {{shiftType}} is on {{shiftDate}}.",
      ctaText: "",
      ctaUrl: "",
      signOff: "Thanks",
      signOffName: "The Team",
    };
    const html = await render(<ShiftReminderEmail {...baseProps} content={content} />);
    expect(html).toContain("Reminder: Waffle Shift");
    expect(html).toContain("Eve");
  });

  it("renders CMS variant with location (covers location && branch in CMS block)", async () => {
    const content = {
      subject: "Shift reminder",
      previewText: "Your shift is tomorrow",
      heading: "Reminder",
      body: "Don't forget your shift.",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<ShiftReminderEmail {...baseProps} location="Main Kitchen" content={content} />);
    expect(html).toContain("Main Kitchen");
  });

  it("renders CMS variant with empty previewText, empty body, and no signOffName (covers || and null branches)", async () => {
    const content = {
      subject: "Shift reminder subject",
      previewText: "", // falsy → falls back to subject
      heading: "Your Shift",
      body: "", // falsy → renders null
      ctaText: "",
      ctaUrl: "",
      signOff: "See you there,",
      signOffName: "", // falsy → renders ""
    };
    const html = await render(<ShiftReminderEmail {...baseProps} content={content} />);
    expect(html).toContain("Your Shift");
    expect(html).toContain("See you there,");
  });
});

// ---------------------------------------------------------------------------
// DonationThanksEmail
// ---------------------------------------------------------------------------

describe("DonationThanksEmail", () => {
  it("renders default variant with amount formatted", async () => {
    const html = await render(<DonationThanksEmail firstName="Frank" amount={100} />);
    expect(html).toContain("Frank");
    expect(html).toContain("$100.00");
  });

  it("renders CMS content variant with body", async () => {
    const content = {
      subject: "Thank you!",
      previewText: "Thanks for your donation",
      heading: "Thank You {{firstName}}",
      body: "We received your donation of {{amount}}.",
      ctaText: "",
      ctaUrl: "",
      signOff: "Gratefully",
      signOffName: "The Team",
    };
    const html = await render(<DonationThanksEmail firstName="Frank" amount={50} content={content} />);
    expect(html).toContain("Thank You Frank");
    expect(html).toContain("$50.00");
  });

  it("renders CMS content variant without body falls back to default copy", async () => {
    const content = {
      subject: "Thank you!",
      previewText: "",
      heading: "Thanks!",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<DonationThanksEmail firstName="Frank" amount={75} content={content} />);
    expect(html).toContain("Frank");
    expect(html).toContain("$75.00");
  });

  it("renders CMS signOff without signOffName shows empty string (line 53 false branch)", async () => {
    const content = {
      subject: "Thanks",
      previewText: "Thank you",
      heading: "Thank You",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "Gratefully,",
      signOffName: "",
    };
    const html = await render(<DonationThanksEmail firstName="Frank" amount={25} content={content} />);
    expect(html).toContain("Gratefully,");
  });
});

// ---------------------------------------------------------------------------
// ApplicationStatusEmail
// ---------------------------------------------------------------------------

describe("ApplicationStatusEmail", () => {
  it("renders invite_sent variant with interview link", async () => {
    const html = await render(
      <ApplicationStatusEmail firstName="Grace" status="invite_sent" interviewLink="https://cal.example.com/book" />,
    );
    expect(html).toContain("Grace");
    expect(html).toContain("https://cal.example.com/book");
  });

  it("renders invite_sent with replyToSchedule=true shows reply instruction", async () => {
    const html = await render(<ApplicationStatusEmail firstName="Grace" status="invite_sent" replyToSchedule={true} />);
    expect(html).toContain("reply to this email");
  });

  it("renders approved variant with payment/whatsapp/meownual links", async () => {
    const html = await render(
      <ApplicationStatusEmail
        firstName="Henry"
        status="approved"
        paymentLink="https://pay.example.com"
        whatsappUrl="https://wa.me/group123"
        meownualUrl="https://meownual.example.com"
        instagramUrl="https://instagram.com/wafflesandhouse"
      />,
    );
    expect(html).toContain("Henry");
    expect(html).toContain("Choose Camp Investment");
    expect(html).toContain("Join WhatsApp Group");
    expect(html).toContain("Read the Meownual");
    expect(html).toContain("@wafflesandhouse");
  });

  it("mentions Camp List in the approved variant only when NEXT_PUBLIC_CAMP_LIST_URL is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", "https://camp-list.example.com");
    expect(await render(<ApplicationStatusEmail firstName="Henry" status="approved" />)).toContain(
      'href="https://camp-list.example.com"',
    );
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", undefined);
    expect(await render(<ApplicationStatusEmail firstName="Henry" status="approved" />)).not.toContain("Camp List");
    vi.unstubAllEnvs();
  });

  it("renders approved variant without optional links", async () => {
    const html = await render(<ApplicationStatusEmail firstName="Henry" status="approved" />);
    expect(html).toContain("Henry");
    expect(html).toContain("Choose Your Camp Investment");
  });

  it("renders waitlisted variant with default content", async () => {
    const html = await render(<ApplicationStatusEmail firstName="Iris" status="waitlisted" />);
    expect(html).toContain("Iris");
    expect(html).toContain("waitlist");
  });

  it("renders rejected variant with default content", async () => {
    const html = await render(<ApplicationStatusEmail firstName="Jack" status="rejected" />);
    expect(html).toContain("Jack");
  });

  it("uses CMS content when provided", async () => {
    const content = {
      subject: "Custom Status",
      previewText: "Update from us",
      heading: "Status Update for {{firstName}}",
      body: "Hi {{firstName}}, your status has changed.",
      ctaText: "",
      ctaUrl: "",
      signOff: "Thanks",
      signOffName: "",
    };
    const html = await render(<ApplicationStatusEmail firstName="Kim" status="approved" content={content} />);
    expect(html).toContain("Status Update for Kim");
  });

  it("falls back to subject when previewText is empty (line 125 || branch)", async () => {
    const content = {
      subject: "Status Subject Fallback",
      previewText: "",
      heading: "Status Update",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<ApplicationStatusEmail firstName="Leo" status="approved" content={content} />);
    expect(html).toContain("Status Subject Fallback");
  });

  it("renders signOffName when provided (line 230 && true branch)", async () => {
    const content = {
      subject: "Status",
      previewText: "Preview",
      heading: "Status",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "Warmly,",
      signOffName: "The Team",
    };
    const html = await render(<ApplicationStatusEmail firstName="Mia" status="approved" content={content} />);
    expect(html).toContain("Warmly,");
    expect(html).toContain("The Team");
  });
});

// ---------------------------------------------------------------------------
// MemberChangeNotificationEmail
// ---------------------------------------------------------------------------

describe("MemberChangeNotificationEmail", () => {
  const baseProps = {
    memberName: "Leo Martin",
    changeType: "Shelter",
    changeDetails: ["Shelter type: tent", "Max occupants: 3"],
    profileUrl: "https://app.example.com/admin/members/123",
  };

  it("renders default variant with member name, change type, and details", async () => {
    const html = await render(<MemberChangeNotificationEmail {...baseProps} />);
    expect(html).toContain("Leo Martin");
    expect(html).toContain("Shelter");
    expect(html).toContain("Shelter type: tent");
    expect(html).toContain("Max occupants: 3");
    expect(html).toContain("View Member Profile");
  });

  it("renders CMS content variant with body", async () => {
    const content = {
      subject: "Member update",
      previewText: "{{memberName}} updated {{changeType}}",
      heading: "Update: {{changeType}}",
      body: "{{memberName}} changed their {{changeType}}.",
      ctaText: "",
      ctaUrl: "",
      signOff: "Admin Team",
      signOffName: "",
    };
    const html = await render(<MemberChangeNotificationEmail {...baseProps} content={content} />);
    expect(html).toContain("Update: Shelter");
    expect(html).toContain("Leo Martin changed their Shelter.");
    expect(html).toContain("Shelter type: tent");
  });

  it("renders CMS content variant without body falls back to default line", async () => {
    const content = {
      subject: "Member update",
      previewText: "",
      heading: "Update",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<MemberChangeNotificationEmail {...baseProps} content={content} />);
    expect(html).toContain("Leo Martin");
    expect(html).toContain("shelter");
  });

  it("renders signOffName truthy branch in CMS variant (line 62)", async () => {
    // line 62: content.signOffName ? ` ${content.signOffName}` : "" — truthy branch
    const content = {
      subject: "Member update",
      previewText: "",
      heading: "Update",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "Warmly,",
      signOffName: "The Admin Team",
    };
    const html = await render(<MemberChangeNotificationEmail {...baseProps} content={content} />);
    expect(html).toContain("The Admin Team");
  });
});

// ---------------------------------------------------------------------------
// BroadcastEmail
// ---------------------------------------------------------------------------

describe("BroadcastEmail", () => {
  it("renders default variant with plain text body", async () => {
    const html = await render(
      <BroadcastEmail firstName="Alice" subject="Camp Update" body="Hello everyone.\n\nSee you soon." />,
    );
    expect(html).toContain("Camp Update");
    expect(html).toContain("Alice");
    expect(html).toContain("Hello everyone.");
  });

  it("renders default variant with HTML body (isHtml branch)", async () => {
    const html = await render(
      <BroadcastEmail firstName="Bob" subject="HTML News" body="<p>Hello <strong>Bob</strong>!</p>" />,
    );
    expect(html).toContain("HTML News");
  });

  it("renders CMS variant with plain text body", async () => {
    const content = {
      subject: "Broadcast Subject",
      previewText: "Preview for {{firstName}}",
      heading: "Camp Update for {{firstName}}",
      body: "Hi {{firstName}}, here is the update.",
      ctaText: "",
      ctaUrl: "",
      signOff: "See you soon,",
      signOffName: "The Team",
    };
    const html = await render(
      <BroadcastEmail firstName="Carol" subject="Sub" body="Plain text body" content={content} />,
    );
    expect(html).toContain("Camp Update for Carol");
    expect(html).toContain("See you soon,");
    expect(html).toContain("The Team");
  });

  it("renders CMS variant with HTML body", async () => {
    const content = {
      subject: "News",
      previewText: "",
      heading: "Update",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(
      <BroadcastEmail firstName="Dave" subject="News" body="<p>Hello <em>Dave</em></p>" content={content} />,
    );
    expect(html).toContain("Update");
  });

  it("renders CMS variant without body falls back to greeting", async () => {
    const content = {
      subject: "Hello",
      previewText: "",
      heading: "Hello {{firstName}}",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<BroadcastEmail firstName="Eve" subject="Hello" body="text" content={content} />);
    expect(html).toContain("Hi ");
    expect(html).toContain("Eve");
  });

  it("replaces {{first_name}} in body", async () => {
    const html = await render(<BroadcastEmail firstName="Frank" subject="Sub" body="Hello {{first_name}}!" />);
    expect(html).toContain("Hello Frank!");
  });

  it("uses content.subject as preview when previewText is empty", async () => {
    const content = {
      subject: "CMS Subject",
      previewText: "",
      heading: "Heading",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<BroadcastEmail firstName="Grace" subject="Fallback" body="text" content={content} />);
    // The preview text falls back to content.subject when previewText is empty
    expect(html).toContain("CMS Subject");
  });

  it("falls back to outer subject for heading when content.heading is empty (line 47 || branch)", async () => {
    const content = {
      subject: "Subject Fallback",
      previewText: "Preview",
      heading: "",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(
      <BroadcastEmail firstName="Test" subject="Outer Subject" body="body text" content={content} />,
    );
    expect(html).toContain("Outer Subject");
  });

  it("uses outer subject as preview when both previewText and content.subject are empty", async () => {
    const content = {
      subject: "",
      previewText: "",
      heading: "Heading",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "Cheers,",
      signOffName: "",
    };
    const html = await render(
      <BroadcastEmail firstName="Hank" subject="Outer Subject" body="text" content={content} />,
    );
    expect(html).toContain("Outer Subject");
    expect(html).toContain("Cheers,");
  });

  it("appends signOffName when provided", async () => {
    const content = {
      subject: "Subj",
      previewText: "Preview",
      heading: "Heading",
      body: "Body text",
      ctaText: "",
      ctaUrl: "",
      signOff: "Best,",
      signOffName: "Camp Team",
    };
    const html = await render(<BroadcastEmail firstName="Iris" subject="Sub" body="text" content={content} />);
    expect(html).toContain("Camp Team");
  });
});

// ---------------------------------------------------------------------------
// BulkImportWelcomeEmail
// ---------------------------------------------------------------------------

describe("BulkImportWelcomeEmail", () => {
  it("renders default variant with firstName", async () => {
    const html = await render(<BulkImportWelcomeEmail firstName="Grace" />);
    expect(html).toContain("Grace");
    expect(html).toContain("wafflecamp.com");
  });

  it("renders CMS variant with body and signOff", async () => {
    const content = {
      subject: "Welcome",
      previewText: "Welcome {{firstName}}",
      heading: "Hey {{firstName}}!",
      body: "We are so glad you joined us.",
      ctaText: "",
      ctaUrl: "",
      signOff: "Warmly,",
      signOffName: "The Team",
    };
    const html = await render(<BulkImportWelcomeEmail firstName="Henry" content={content} />);
    expect(html).toContain("Hey Henry!");
    expect(html).toContain("Warmly,");
    expect(html).toContain("The Team");
  });

  it("renders CMS variant without body falls back to greeting", async () => {
    const content = {
      subject: "Welcome",
      previewText: "",
      heading: "Welcome",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<BulkImportWelcomeEmail firstName="Iris" content={content} />);
    // React inserts comment nodes between JSX text and expressions, so check parts separately
    expect(html).toContain("Hey ");
    expect(html).toContain("Iris");
  });

  it("renders CMS variant without signOff shows default sign-off", async () => {
    const content = {
      subject: "Welcome",
      previewText: "",
      heading: "Hi",
      body: "Content here",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<BulkImportWelcomeEmail firstName="Jack" content={content} />);
    expect(html).toContain("playa");
  });

  it("renders signOff without signOffName shows empty string (line 50 false branch)", async () => {
    const content = {
      subject: "Welcome",
      previewText: "Hi {{firstName}}",
      heading: "Welcome!",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "Thanks,",
      signOffName: "",
    };
    const html = await render(<BulkImportWelcomeEmail firstName="Kim" content={content} />);
    expect(html).toContain("Thanks,");
  });
});

// ---------------------------------------------------------------------------
// DocumentReminderEmail
// ---------------------------------------------------------------------------

describe("DocumentReminderEmail", () => {
  const baseProps = {
    firstName: "Kim",
    documentName: "Liability Waiver",
    deadline: "2026-08-01",
    signUrl: "https://wafflecamp.com/sign/123",
    reminderType: "initial" as const,
  };

  it("renders default initial reminder", async () => {
    const html = await render(<DocumentReminderEmail {...baseProps} />);
    expect(html).toContain("Kim");
    expect(html).toContain("Liability Waiver");
    expect(html).toContain("Sign Document");
    expect(html).toContain("earliest convenience");
  });

  it.each([
    "7day",
    "3day",
    "1day",
    "overdue",
  ] as const)("renders urgency text for reminderType=%s", async (reminderType) => {
    const html = await render(<DocumentReminderEmail {...baseProps} reminderType={reminderType} />);
    expect(html).toContain("Liability Waiver");
  });

  it("renders CMS variant with ctaText/ctaUrl", async () => {
    const content = {
      subject: "Sign your docs",
      previewText: "Action required",
      heading: "Please Sign {{documentName}}",
      body: "Hi {{firstName}}, please sign the document before {{deadline}}.",
      ctaText: "Sign Now",
      ctaUrl: "{{signUrl}}",
      signOff: "Thanks",
      signOffName: "",
    };
    const html = await render(<DocumentReminderEmail {...baseProps} content={content} />);
    expect(html).toContain("Please Sign Liability Waiver");
    expect(html).toContain("Sign Now");
  });

  it("renders CMS variant without ctaText falls back to Sign Document link", async () => {
    const content = {
      subject: "Sign docs",
      previewText: "",
      heading: "Document Required",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<DocumentReminderEmail {...baseProps} content={content} />);
    expect(html).toContain("Sign Document");
    expect(html).toContain("https://wafflecamp.com/sign/123");
  });

  it("renders signOffName truthy branch in CMS variant (line 63)", async () => {
    // line 63: content.signOffName ? ` ${content.signOffName}` : "" — truthy branch
    const content = {
      subject: "Sign your docs",
      previewText: "",
      heading: "Please Sign {{documentName}}",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "Thanks,",
      signOffName: "The Admin Team",
    };
    const html = await render(<DocumentReminderEmail {...baseProps} content={content} />);
    expect(html).toContain("The Admin Team");
  });
});

// ---------------------------------------------------------------------------
// InterviewCancellationEmail
// ---------------------------------------------------------------------------

describe("InterviewCancellationEmail", () => {
  const baseProps = {
    candidateName: "Leo Stone",
    wasAt: new Date("2026-08-15T17:00:00Z"),
    timezone: "America/Los_Angeles",
  };

  it("renders candidate variant without rebookUrl", async () => {
    const html = await render(<InterviewCancellationEmail {...baseProps} />);
    expect(html).toContain("Leo Stone");
    expect(html).toContain("Interview Cancelled");
  });

  it("renders candidate variant with rebookUrl shows reschedule link", async () => {
    const html = await render(<InterviewCancellationEmail {...baseProps} rebookUrl="https://cal.com/reschedule" />);
    expect(html).toContain("https://cal.com/reschedule");
    expect(html).toContain("Schedule New Interview");
  });

  it("renders interviewer copy variant", async () => {
    const html = await render(<InterviewCancellationEmail {...baseProps} isInterviewerCopy />);
    expect(html).toContain("Leo Stone");
    expect(html).toContain("free on your calendar");
  });

  it("renders CMS variant with ctaText and rebookUrl", async () => {
    const content = {
      subject: "Cancelled",
      previewText: "Interview cancelled",
      heading: "Interview Cancelled",
      body: "Hi {{candidateName}}, your interview on {{wasAtDate}} is cancelled.",
      ctaText: "Rebook",
      ctaUrl: "{{rebookUrl}}",
      signOff: "Sorry for the inconvenience",
      signOffName: "Admin",
    };
    const html = await render(
      <InterviewCancellationEmail {...baseProps} rebookUrl="https://cal.com/rebook" content={content} />,
    );
    expect(html).toContain("Rebook");
    expect(html).toContain("Sorry for the inconvenience");
  });

  it("renders CMS variant without ctaText (no button rendered)", async () => {
    const content = {
      subject: "Cancelled",
      previewText: "",
      heading: "Cancelled",
      body: "Interview cancelled.",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<InterviewCancellationEmail {...baseProps} content={content} />);
    expect(html).toContain("Cancelled");
  });
});

// ---------------------------------------------------------------------------
// InterviewConfirmationEmail
// ---------------------------------------------------------------------------

describe("InterviewConfirmationEmail", () => {
  const baseProps = {
    candidateName: "Maya Green",
    interviewerName: "Noah Brown",
    startsAt: new Date("2026-08-20T19:00:00Z"),
    timezone: "America/New_York",
    duration: 45,
  };

  it("renders candidate variant without meetLink", async () => {
    const html = await render(<InterviewConfirmationEmail {...baseProps} />);
    expect(html).toContain("Maya Green");
    expect(html).toContain("Interview Confirmed");
    expect(html).toContain("Noah Brown");
  });

  it("renders candidate variant with meetLink shows join button", async () => {
    const html = await render(<InterviewConfirmationEmail {...baseProps} meetLink="https://meet.google.com/abc" />);
    expect(html).toContain("https://meet.google.com/abc");
    expect(html).toContain("Join Video Call");
  });

  it("renders interviewer copy without meetLink", async () => {
    const html = await render(<InterviewConfirmationEmail {...baseProps} isInterviewerCopy />);
    expect(html).toContain("Noah Brown");
    expect(html).toContain("Maya Green");
    expect(html).toContain("New Interview Scheduled");
  });

  it("renders interviewer copy with meetLink shows join button", async () => {
    const html = await render(
      <InterviewConfirmationEmail {...baseProps} isInterviewerCopy meetLink="https://meet.google.com/xyz" />,
    );
    expect(html).toContain("Join Google Meet");
  });

  it("renders CMS variant with meetLink and signOffName", async () => {
    const content = {
      subject: "Confirmed",
      previewText: "Interview confirmed",
      heading: "Interview with {{candidateName}}",
      body: "Hi {{interviewerName}}, you have an interview with {{candidateName}}.",
      ctaText: "Join Call",
      ctaUrl: "{{meetLink}}",
      signOff: "Best,",
      signOffName: "Admin",
    };
    const html = await render(
      <InterviewConfirmationEmail {...baseProps} meetLink="https://meet.google.com/ccc" content={content} />,
    );
    expect(html).toContain("Interview with Maya Green");
    expect(html).toContain("Join Call");
    expect(html).toContain("Admin");
  });

  it("renders CMS variant without signOff or meetLink", async () => {
    const content = {
      subject: "Confirmed",
      previewText: "",
      heading: "Confirmed",
      body: "Your interview is confirmed.",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<InterviewConfirmationEmail {...baseProps} content={content} />);
    expect(html).toContain("Confirmed");
  });
});

// ---------------------------------------------------------------------------
// InterviewReplyForwardEmail
// ---------------------------------------------------------------------------

describe("InterviewReplyForwardEmail", () => {
  it("renders with fromEmail and messageBody", async () => {
    const html = await render(
      <InterviewReplyForwardEmail
        fromEmail="alice@example.com"
        messageBody="I need to reschedule my interview."
        subject="Re: Interview"
      />,
    );
    expect(html).toContain("alice@example.com");
    expect(html).toContain("I need to reschedule my interview.");
    expect(html).toContain("Re: Interview");
  });

  it("renders without subject (empty string skips subject line)", async () => {
    const html = await render(
      <InterviewReplyForwardEmail fromEmail="bob@example.com" messageBody="Thanks!" subject="" />,
    );
    expect(html).toContain("bob@example.com");
    expect(html).not.toContain("Subject:");
  });
});

// ---------------------------------------------------------------------------
// KitchenBriefingEmail
// ---------------------------------------------------------------------------

describe("KitchenBriefingEmail", () => {
  it("renders default variant", async () => {
    const html = await render(
      <KitchenBriefingEmail date="Monday, August 25" briefingContent="Prep 200 pancakes.\nStart at 6am." />,
    );
    expect(html).toContain("Monday, August 25");
    expect(html).toContain("Prep 200 pancakes.");
    expect(html).toContain("auto-generated");
  });

  it("renders CMS variant with body and signOff", async () => {
    const content = {
      subject: "Kitchen Briefing",
      previewText: "Today's briefing for {{date}}",
      heading: "Briefing for {{date}}",
      body: "Good morning team! Today is {{date}}.",
      ctaText: "",
      ctaUrl: "",
      signOff: "Ready to cook!",
      signOffName: "Chef",
    };
    const html = await render(<KitchenBriefingEmail date="Tuesday" briefingContent="Cook eggs." content={content} />);
    expect(html).toContain("Briefing for Tuesday");
    expect(html).toContain("Ready to cook!");
    expect(html).toContain("Chef");
  });

  it("renders CMS variant without body shows default intro", async () => {
    const content = {
      subject: "Briefing",
      previewText: "",
      heading: "Briefing",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<KitchenBriefingEmail date="Wednesday" briefingContent="Cook." content={content} />);
    expect(html).toContain("Good morning");
    expect(html).toContain("auto-generated");
  });

  it("renders CMS variant without signOff shows default footer", async () => {
    const content = {
      subject: "Briefing",
      previewText: "",
      heading: "Briefing",
      body: "Prep the kitchen.",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<KitchenBriefingEmail date="Thursday" briefingContent="Eggs." content={content} />);
    expect(html).toContain("auto-generated");
  });

  it("renders signOffName truthy branch when signOff and signOffName are both set (line 40)", async () => {
    const content = {
      subject: "Briefing",
      previewText: "",
      heading: "Morning Briefing",
      body: "Start the grills.",
      ctaText: "",
      ctaUrl: "",
      signOff: "Thanks,",
      signOffName: "Chef Maria",
    };
    const html = await render(<KitchenBriefingEmail date="Friday" briefingContent="Waffles." content={content} />);
    expect(html).toContain("Chef Maria");
  });

  it("renders signOff without signOffName (line 40 false branch)", async () => {
    const content = {
      subject: "Briefing",
      previewText: "",
      heading: "Morning Briefing",
      body: "Start the grills.",
      ctaText: "",
      ctaUrl: "",
      signOff: "Thanks,",
      signOffName: "",
    };
    const html = await render(<KitchenBriefingEmail date="Saturday" briefingContent="Waffles." content={content} />);
    expect(html).toContain("Thanks,");
    expect(html).not.toContain("undefined");
  });
});

// ---------------------------------------------------------------------------
// MeetingInvitationEmail
// ---------------------------------------------------------------------------

describe("MeetingInvitationEmail", () => {
  const baseProps = {
    firstName: "Olivia",
    meetingTitle: "All-Hands Camp Meeting",
    dateOptions: [{ starts_at: "2026-08-10T20:00:00Z", ends_at: "2026-08-10T21:00:00Z", location: "Main Stage" }],
    isMandatory: false,
  };

  it("renders optional meeting with date options and location", async () => {
    const html = await render(<MeetingInvitationEmail {...baseProps} />);
    expect(html).toContain("Olivia");
    expect(html).toContain("All-Hands Camp Meeting");
    expect(html).toContain("Main Stage");
    expect(html).toContain("RSVP Now");
  });

  it("renders mandatory meeting shows required label", async () => {
    const html = await render(<MeetingInvitationEmail {...baseProps} isMandatory />);
    expect(html).toContain("Required Meeting");
    expect(html).toContain("mandatory");
  });

  it("renders with meetingDescription", async () => {
    const html = await render(<MeetingInvitationEmail {...baseProps} meetingDescription="This is very important." />);
    expect(html).toContain("This is very important.");
  });

  it("renders date option without ends_at and without location", async () => {
    const html = await render(
      <MeetingInvitationEmail {...baseProps} dateOptions={[{ starts_at: "2026-08-12T18:00:00Z" }]} />,
    );
    expect(html).toContain("Olivia");
  });
});

// ---------------------------------------------------------------------------
// NewApplicantNotificationEmail
// ---------------------------------------------------------------------------

describe("NewApplicantNotificationEmail", () => {
  const baseProps = {
    applicantName: "Peter Quinn",
    applicantEmail: "peter@example.com",
    applicationsUrl: "https://wafflecamp.com/admin/applications",
  };

  it("renders default variant with applicant info", async () => {
    const html = await render(<NewApplicantNotificationEmail {...baseProps} />);
    expect(html).toContain("Peter Quinn");
    expect(html).toContain("peter@example.com");
    expect(html).toContain("Review Applications");
  });

  it("renders CMS variant with body", async () => {
    const content = {
      subject: "New applicant",
      previewText: "{{applicantName}} applied",
      heading: "New Application from {{applicantName}}",
      body: "{{applicantName}} ({{applicantEmail}}) just applied.",
      ctaText: "",
      ctaUrl: "",
      signOff: "Review soon",
      signOffName: "",
    };
    const html = await render(<NewApplicantNotificationEmail {...baseProps} content={content} />);
    expect(html).toContain("New Application from Peter Quinn");
    expect(html).toContain("Review Applications");
    expect(html).toContain("Review soon");
  });

  it("renders CMS variant without body falls back to inline mention", async () => {
    const content = {
      subject: "New applicant",
      previewText: "",
      heading: "New Application",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<NewApplicantNotificationEmail {...baseProps} content={content} />);
    expect(html).toContain("Peter Quinn");
    expect(html).toContain("peter@example.com");
  });

  it("renders signOffName truthy branch in CMS variant (line 52)", async () => {
    // line 52: content.signOffName ? ` ${content.signOffName}` : "" — truthy branch
    const content = {
      subject: "New applicant",
      previewText: "",
      heading: "New Application from {{applicantName}}",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "Thanks,",
      signOffName: "Admissions",
    };
    const html = await render(<NewApplicantNotificationEmail {...baseProps} content={content} />);
    expect(html).toContain("Admissions");
  });
});

// ---------------------------------------------------------------------------
// OnboardingReminderEmail
// ---------------------------------------------------------------------------

describe("OnboardingReminderEmail", () => {
  const singleItem = [
    {
      title: "Pay Dues",
      description: "Please pay your dues.",
      actionUrl: "https://pay.example.com",
      actionLabel: "Pay Now",
    },
  ];
  const multipleItems = [
    { title: "Pay Dues", description: "Pay your dues." },
    { title: "Sign Waiver", description: "Sign the waiver.", actionUrl: "https://sign.example.com" },
  ];

  it("renders default variant with single item (no actionUrl branch for item without url)", async () => {
    const html = await render(
      <OnboardingReminderEmail firstName="Rachel" pendingItems={singleItem} daysSinceApproval={3} />,
    );
    expect(html).toContain("Rachel");
    expect(html).toContain("Pay Dues");
    expect(html).toContain("Pay Now");
  });

  it("renders default variant with multiple items uses plural phrasing", async () => {
    const html = await render(
      <OnboardingReminderEmail firstName="Sam" pendingItems={multipleItems} daysSinceApproval={7} />,
    );
    expect(html).toContain("Sam");
    expect(html).toContain("Sign Waiver");
    expect(html).toContain("Complete Now");
  });

  it("renders CMS variant with body and signOff", async () => {
    const content = {
      subject: "Reminder",
      previewText: "Hey {{firstName}}!",
      heading: "Reminder for {{firstName}}",
      body: "Please complete your onboarding, {{firstName}}.",
      ctaText: "",
      ctaUrl: "",
      signOff: "Cheers,",
      signOffName: "Admin",
    };
    const html = await render(
      <OnboardingReminderEmail firstName="Tara" pendingItems={singleItem} daysSinceApproval={5} content={content} />,
    );
    expect(html).toContain("Reminder for Tara");
    expect(html).toContain("Cheers,");
  });

  it("renders CMS variant without body (no body rendered)", async () => {
    const content = {
      subject: "Reminder",
      previewText: "",
      heading: "Reminder",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(
      <OnboardingReminderEmail firstName="Uma" pendingItems={multipleItems} daysSinceApproval={2} content={content} />,
    );
    expect(html).toContain("Pay Dues");
  });

  it("renders signOff without signOffName (line 57 false branch)", async () => {
    const content = {
      subject: "Reminder",
      previewText: "",
      heading: "Reminder",
      body: "Complete onboarding.",
      ctaText: "",
      ctaUrl: "",
      signOff: "Thanks,",
      signOffName: "",
    };
    const html = await render(
      <OnboardingReminderEmail firstName="Vera" pendingItems={singleItem} daysSinceApproval={3} content={content} />,
    );
    expect(html).toContain("Thanks,");
    expect(html).not.toContain("undefined");
  });
});

// ---------------------------------------------------------------------------
// PaymentConfirmationEmail
// ---------------------------------------------------------------------------

describe("PaymentConfirmationEmail", () => {
  const baseProps = { firstName: "Victor", amount: 250, portalUrl: "https://wafflecamp.com/member" };

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("mentions Camp List only when NEXT_PUBLIC_CAMP_LIST_URL is set", async () => {
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", "https://camp-list.example.com");
    const withLink = await render(<PaymentConfirmationEmail {...baseProps} isFullyPaid />);
    expect(withLink).toContain('href="https://camp-list.example.com"');
    vi.stubEnv("NEXT_PUBLIC_CAMP_LIST_URL", undefined);
    const without = await render(<PaymentConfirmationEmail {...baseProps} isFullyPaid />);
    expect(without).not.toContain("Camp List");
  });

  it("renders fully-paid variant", async () => {
    const html = await render(<PaymentConfirmationEmail {...baseProps} isFullyPaid />);
    expect(html).toContain("Victor");
    expect(html).toContain("$250.00");
    expect(html).toContain("Officially a Waffle");
    expect(html).toContain("Go to Member Portal");
  });

  it("renders partial-payment variant", async () => {
    const html = await render(<PaymentConfirmationEmail {...baseProps} isFullyPaid={false} />);
    expect(html).toContain("Victor");
    expect(html).toContain("$250.00");
    expect(html).toContain("remaining balance");
    expect(html).toContain("View Payment Status");
  });

  it("renders CMS variant with ctaText and signOff", async () => {
    const content = {
      subject: "Payment received",
      previewText: "Thank you {{firstName}}",
      heading: "Thanks {{firstName}}!",
      body: "We received {{amount}} from you.",
      ctaText: "Go to Portal",
      ctaUrl: "{{portalUrl}}",
      signOff: "With gratitude,",
      signOffName: "",
    };
    const html = await render(<PaymentConfirmationEmail {...baseProps} isFullyPaid content={content} />);
    expect(html).toContain("Thanks Victor!");
    expect(html).toContain("Go to Portal");
    expect(html).toContain("With gratitude,");
  });

  it("renders CMS variant without ctaText (no button)", async () => {
    const content = {
      subject: "Payment",
      previewText: "",
      heading: "Payment",
      body: "Received.",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<PaymentConfirmationEmail {...baseProps} isFullyPaid={false} content={content} />);
    expect(html).toContain("Payment");
  });

  it("renders signOffName truthy branch in CMS variant (line 69)", async () => {
    // line 69: c.signOffName ? ` ${c.signOffName}` : "" — truthy branch
    const content = {
      subject: "Payment received",
      previewText: "",
      heading: "Thanks {{firstName}}!",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "With gratitude,",
      signOffName: "The Finance Team",
    };
    const html = await render(<PaymentConfirmationEmail {...baseProps} isFullyPaid content={content} />);
    expect(html).toContain("The Finance Team");
  });
});

// ---------------------------------------------------------------------------
// PaymentReminderEmail
// ---------------------------------------------------------------------------

describe("PaymentReminderEmail", () => {
  const baseProps = {
    firstName: "Wendy",
    amountOwed: 150,
    dueDate: "2026-07-15",
    paymentUrl: "https://pay.example.com/dues",
  };

  it("renders default variant with amount and due date", async () => {
    const html = await render(<PaymentReminderEmail {...baseProps} />);
    expect(html).toContain("Wendy");
    expect(html).toContain("150.00");
    expect(html).toContain("2026-07-15");
    expect(html).toContain("Pay Now");
  });

  it("renders CMS variant with ctaText", async () => {
    const content = {
      subject: "Payment reminder",
      previewText: "Reminder for {{firstName}}",
      heading: "Pay Now, {{firstName}}",
      body: "Hi {{firstName}}, you owe $" + "{{amountOwed}} by {{dueDate}}.",
      ctaText: "Pay Here",
      ctaUrl: "{{paymentUrl}}",
      signOff: "Thanks!",
      signOffName: "",
    };
    const html = await render(<PaymentReminderEmail {...baseProps} content={content} />);
    expect(html).toContain("Pay Now, Wendy");
    expect(html).toContain("Pay Here");
    expect(html).toContain("Thanks!");
  });

  it("renders CMS variant without ctaText (no CTA link)", async () => {
    const content = {
      subject: "Reminder",
      previewText: "",
      heading: "Reminder",
      body: "Pay your dues.",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<PaymentReminderEmail {...baseProps} content={content} />);
    expect(html).toContain("Reminder");
  });
});

// ---------------------------------------------------------------------------
// ShiftAssignmentNotificationEmail
// ---------------------------------------------------------------------------

describe("ShiftAssignmentNotificationEmail", () => {
  const singleShift = [
    { shiftType: "Waffle Shift", shiftDate: "Friday, Aug 28", startTime: "8:00 AM", endTime: "10:00 AM" },
  ];
  const shiftWithRole = [
    { shiftType: "Kitchen", shiftDate: "Sat, Aug 29", startTime: "6:00 AM", endTime: "9:00 AM", role: "lead" },
    { shiftType: "Kitchen", shiftDate: "Sat, Aug 29", startTime: "6:00 AM", endTime: "9:00 AM", role: "volunteer" },
  ];

  it("renders default variant with single shift", async () => {
    const html = await render(<ShiftAssignmentNotificationEmail firstName="Xavier" shifts={singleShift} />);
    expect(html).toContain("Xavier");
    expect(html).toContain("Waffle Shift");
    expect(html).toContain("8:00 AM");
    expect(html).toContain("View Your Shifts");
  });

  it("renders role label when role is not 'volunteer'", async () => {
    const html = await render(<ShiftAssignmentNotificationEmail firstName="Yara" shifts={shiftWithRole} />);
    expect(html).toContain("Lead");
  });

  it("renders CMS variant with body and signOff", async () => {
    const content = {
      subject: "Shifts assigned",
      previewText: "Your shifts, {{firstName}}",
      heading: "Shifts for {{firstName}}",
      body: "Hi {{firstName}}, you have been assigned shifts.",
      ctaText: "See Shifts",
      ctaUrl: "{{portalUrl}}",
      signOff: "Thank you,",
      signOffName: "Camp Leads",
    };
    const html = await render(
      <ShiftAssignmentNotificationEmail firstName="Zoe" shifts={singleShift} content={content} />,
    );
    expect(html).toContain("Shifts for Zoe");
    expect(html).toContain("Thank you,");
    expect(html).toContain("Camp Leads");
  });

  it("renders CMS variant without body shows greeting fallback", async () => {
    const content = {
      subject: "Shifts",
      previewText: "",
      heading: "Your Shifts",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(
      <ShiftAssignmentNotificationEmail firstName="Alex" shifts={singleShift} content={content} />,
    );
    // React inserts comment nodes around expressions, so check "Hi " and name separately
    expect(html).toContain("Hi ");
    expect(html).toContain("Alex");
  });

  it("CMS variant with non-volunteer role shows role label (line 52 true branch in CMS)", async () => {
    const content = {
      subject: "Shifts",
      previewText: "Your shifts",
      heading: "Shifts",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const leadShift = [
      { shiftType: "Kitchen", shiftDate: "Sat, Aug 29", startTime: "6:00 AM", endTime: "9:00 AM", role: "lead" },
    ];
    const html = await render(
      <ShiftAssignmentNotificationEmail firstName="Test" shifts={leadShift} content={content} />,
    );
    expect(html).toContain("Lead");
  });

  it("CMS variant with volunteer role hides role label (line 52 false branch)", async () => {
    const content = {
      subject: "Shifts",
      previewText: "Your shifts",
      heading: "Shifts",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "Thanks,",
      signOffName: "",
    };
    const volunteerShift = [
      { shiftType: "Kitchen", shiftDate: "Sat, Aug 29", startTime: "6:00 AM", endTime: "9:00 AM", role: "volunteer" },
    ];
    const html = await render(
      <ShiftAssignmentNotificationEmail firstName="Test" shifts={volunteerShift} content={content} />,
    );
    expect(html).toContain("Kitchen");
    // volunteer role should not add a role label
    expect(html).not.toContain("Volunteer");
  });

  it("CMS variant with signOff but no signOffName renders empty string (line 66 false branch)", async () => {
    const content = {
      subject: "Shifts",
      previewText: "Your shifts",
      heading: "Shifts",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "Thank you,",
      signOffName: "",
    };
    const html = await render(
      <ShiftAssignmentNotificationEmail firstName="Test" shifts={singleShift} content={content} />,
    );
    expect(html).toContain("Thank you,");
  });

  it("renders all special role labels from formatRole", async () => {
    const specialRoles = [
      "grill_master",
      "batter_maker",
      "fluffer",
      "water",
      "pump_trucks",
      "placement",
      "power_hookup",
      "burn_barrel",
      "compost_recycling",
      "custom_role",
    ];
    for (const role of specialRoles) {
      const shifts = [
        { shiftType: "Kitchen", shiftDate: "Sat, Aug 29", startTime: "6:00 AM", endTime: "9:00 AM", role },
      ];
      const html = await render(<ShiftAssignmentNotificationEmail firstName="Test" shifts={shifts} />);
      expect(html).toContain("Kitchen");
    }
  });
});

// ---------------------------------------------------------------------------
// ShelterJoinRequestEmail
// ---------------------------------------------------------------------------

describe("ShelterJoinRequestEmail", () => {
  it("renders with requester, owner, and shelter info", async () => {
    const html = await render(
      <ShelterJoinRequestEmail
        ownerName="Bailey"
        requesterName="Casey"
        shelterName="The Waffle Dome"
        confirmUrl="https://wafflecamp.com/shelters/123/confirm"
      />,
    );
    expect(html).toContain("Bailey");
    expect(html).toContain("Casey");
    expect(html).toContain("The Waffle Dome");
    expect(html).toContain("Confirm Join Request");
  });
});

// ---------------------------------------------------------------------------
// ShelterPayerRequestEmail
// ---------------------------------------------------------------------------

describe("ShelterPayerRequestEmail", () => {
  it("renders with payer, requester and year", async () => {
    const html = await render(<ShelterPayerRequestEmail payerName="Dana" requesterName="Ellis" year={2026} />);
    expect(html).toContain("Dana");
    expect(html).toContain("Ellis");
    expect(html).toContain("2026");
    expect(html).toContain("Set Up Your Shelter");
  });
});

// ---------------------------------------------------------------------------
// TicketInviteEmail
// ---------------------------------------------------------------------------

describe("TicketInviteEmail", () => {
  it("renders with ticket title and sign-in URL", async () => {
    const html = await render(
      <TicketInviteEmail
        firstName="Finn"
        ticketTitle="General Admission"
        signInUrl="https://wafflecamp.com/auth/login?token=abc123"
      />,
    );
    expect(html).toContain("Finn");
    expect(html).toContain("General Admission");
    expect(html).toContain("Set Up Your Account");
  });
});

// ---------------------------------------------------------------------------
// TravelDateNudgeEmail
// ---------------------------------------------------------------------------

describe("TravelDateNudgeEmail", () => {
  const baseProps = {
    firstName: "Georgia",
    profileUrl: "https://wafflecamp.com/member/profile",
    missingArrival: true,
    missingDeparture: false,
  };

  it("renders missing arrival only", async () => {
    const html = await render(<TravelDateNudgeEmail {...baseProps} />);
    expect(html).toContain("Georgia");
    expect(html).toContain("arrival date");
    expect(html).toContain("Update My Dates");
  });

  it("renders missing departure only", async () => {
    const html = await render(<TravelDateNudgeEmail {...baseProps} missingArrival={false} missingDeparture />);
    expect(html).toContain("departure date");
  });

  it("renders both arrival and departure missing", async () => {
    const html = await render(<TravelDateNudgeEmail {...baseProps} missingArrival missingDeparture />);
    expect(html).toContain("arrival and departure dates");
    expect(html).toContain("are");
  });

  it("renders CMS variant with ctaText and signOff", async () => {
    const content = {
      subject: "Travel dates needed",
      previewText: "Hey {{firstName}}",
      heading: "Please update your {{dateLabel}}",
      body: "We need your {{dateLabel}}, {{firstName}}.",
      ctaText: "Update Profile",
      ctaUrl: "{{profileUrl}}",
      signOff: "Thanks!",
      signOffName: "",
    };
    const html = await render(<TravelDateNudgeEmail {...baseProps} content={content} />);
    expect(html).toContain("Please update your arrival date");
    expect(html).toContain("Update Profile");
    expect(html).toContain("Thanks!");
  });

  it("renders CMS variant without ctaText (no CTA button)", async () => {
    const content = {
      subject: "Dates",
      previewText: "",
      heading: "Dates",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<TravelDateNudgeEmail {...baseProps} content={content} />);
    expect(html).toContain("Dates");
  });

  it("renders signOffName truthy branch in CMS variant (line 47)", async () => {
    // line 47: content.signOffName ? ` ${content.signOffName}` : "" — truthy branch
    const content = {
      subject: "Travel dates needed",
      previewText: "",
      heading: "Update your dates",
      body: "",
      ctaText: "",
      ctaUrl: "",
      signOff: "Thanks!",
      signOffName: "The Camp Team",
    };
    const html = await render(<TravelDateNudgeEmail {...baseProps} content={content} />);
    expect(html).toContain("The Camp Team");
  });
});

// ---------------------------------------------------------------------------
// ApplicationReceivedEmail
// ---------------------------------------------------------------------------

describe("ApplicationReceivedEmail", () => {
  it("renders default variant with applicant name and sign-off (signOffName truthy branch)", async () => {
    // DEFAULTS has signOffName: "The Waffles & House Team" → covers c.signOffName && true
    const html = await render(<ApplicationReceivedEmail firstName="Jordan" />);
    expect(html).toContain("Jordan");
    expect(html).toContain("The Waffles &amp; House Team");
  });

  it("renders CMS variant with empty previewText falls back to subject (|| right branch)", async () => {
    // c.previewText || c.subject — right branch when previewText is empty
    const content = {
      subject: "Application received",
      previewText: "",
      heading: "We got your application",
      body: "Hi {{firstName}}, we received your application.",
      ctaText: "",
      ctaUrl: "",
      signOff: "Cheers,",
      signOffName: "The Team",
    };
    const html = await render(<ApplicationReceivedEmail firstName="Jordan" content={content} />);
    expect(html).toContain("We got your application");
    expect(html).toContain("The Team");
  });

  it("renders CMS variant with no signOff (signOff && false branch)", async () => {
    const content = {
      subject: "Application received",
      previewText: "You applied",
      heading: "Application Received",
      body: "Thank you, {{firstName}}.",
      ctaText: "",
      ctaUrl: "",
      signOff: "",
      signOffName: "",
    };
    const html = await render(<ApplicationReceivedEmail firstName="Jordan" content={content} />);
    expect(html).toContain("Application Received");
  });

  it("renders CMS variant with signOff but no signOffName (signOffName && false branch)", async () => {
    const content = {
      subject: "Application received",
      previewText: "You applied",
      heading: "Application Received",
      body: "Thank you, {{firstName}}.",
      ctaText: "",
      ctaUrl: "",
      signOff: "Best,",
      signOffName: "",
    };
    const html = await render(<ApplicationReceivedEmail firstName="Jordan" content={content} />);
    expect(html).toContain("Best,");
  });
});
