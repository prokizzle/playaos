import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetEmailSendProps = vi.hoisted(() => vi.fn());
const mockGetOrgName = vi.hoisted(() => vi.fn());
const mockGetOrgBrandingExtras = vi.hoisted(() => vi.fn());
const mockSendEmail = vi.hoisted(() => vi.fn());
const mockApplicationStatusEmail = vi.hoisted(() => vi.fn((_props: unknown) => "mocked-email"));

vi.mock("@playa-os/portal-data/email/email-content", () => ({
  getEmailSendProps: (...a: unknown[]) => mockGetEmailSendProps(...a),
}));

vi.mock("@playa-os/portal-data/config/org-branding", () => ({
  getOrgName: (...a: unknown[]) => mockGetOrgName(...a),
}));

vi.mock("@playa-os/portal-data/config/org-branding-extras", () => ({
  getOrgBrandingExtras: (...a: unknown[]) => mockGetOrgBrandingExtras(...a),
}));

vi.mock("@playa-os/portal-data/email/client", () => ({
  sendEmail: (...a: unknown[]) => mockSendEmail(...a),
}));

vi.mock("@playa-os/portal-data/email/templates/application-status", () => ({
  ApplicationStatusEmail: (props: unknown) => mockApplicationStatusEmail(props),
}));

import { sendApplicantStatusEmail } from "./notifications";

describe("sendApplicantStatusEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetOrgName.mockResolvedValue("BRC Pickleball Club");
    mockGetOrgBrandingExtras.mockResolvedValue({ budgetEmail: null, classifiedsUrl: null, instagramHandle: null });
    mockGetEmailSendProps.mockResolvedValue({
      subject: "You're approved!",
      baseContent: { logoText: "BRC Pickleball Club", footerText: "BRC Pickleball Club • Burning Man" },
      templateContent: null,
    });
    mockSendEmail.mockResolvedValue(undefined);
  });

  it("threads orgId into getEmailSendProps and passes campName into the template body path", async () => {
    await sendApplicantStatusEmail({
      to: "member@example.com",
      memberId: "member-1",
      orgId: "org-1",
      firstName: "Sam",
      status: "approved",
      templateId: "application_status_approved",
      templateVars: { firstName: "Sam" },
      defaultSubject: "You're approved!",
      emailType: "application_approved",
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_status_approved",
      { firstName: "Sam" },
      expect.objectContaining({ orgId: "org-1", defaultSubject: "You're approved!" }),
    );
    expect(mockGetOrgName).toHaveBeenCalledWith("org-1");

    const templateArgs = mockApplicationStatusEmail.mock.calls[0]?.[0] as {
      campName: string;
      baseContent: { logoText: string };
      firstName: string;
      status: string;
    };
    expect(templateArgs.campName).toBe("BRC Pickleball Club");
    expect(templateArgs.baseContent.logoText).toBe("BRC Pickleball Club");
    expect(templateArgs.firstName).toBe("Sam");
    expect(templateArgs.status).toBe("approved");

    expect(mockSendEmail).toHaveBeenCalledWith(
      expect.objectContaining({
        to: "member@example.com",
        subject: "You're approved!",
        orgId: "org-1",
        memberId: "member-1",
        emailType: "application_approved",
      }),
    );
  });

  it("threads instagramHandle and classifiedsUrl from getOrgBrandingExtras into the template", async () => {
    mockGetOrgBrandingExtras.mockResolvedValue({
      budgetEmail: null,
      classifiedsUrl: "https://classifieds.example.com",
      instagramHandle: "brcpickleball",
    });

    await sendApplicantStatusEmail({
      to: "member@example.com",
      memberId: "member-1",
      orgId: "org-1",
      firstName: "Sam",
      status: "approved",
      templateId: "application_status_approved",
      templateVars: { firstName: "Sam" },
      defaultSubject: "You're approved!",
      emailType: "application_approved",
    });

    expect(mockGetOrgBrandingExtras).toHaveBeenCalledWith("org-1");
    const templateArgs = mockApplicationStatusEmail.mock.calls[0]?.[0] as {
      instagramHandle?: string;
      classifiedsUrl?: string;
    };
    expect(templateArgs.instagramHandle).toBe("brcpickleball");
    expect(templateArgs.classifiedsUrl).toBe("https://classifieds.example.com");
  });

  it("forwards paymentLink and interviewLink extras into the template when provided", async () => {
    await sendApplicantStatusEmail({
      to: "member@example.com",
      memberId: "member-1",
      orgId: "org-1",
      firstName: "Sam",
      status: "approved",
      templateId: "application_status_approved",
      templateVars: { firstName: "Sam", paymentLink: "https://camp.example/member/pay-dues" },
      defaultSubject: "You're approved!",
      emailType: "application_approved",
      extras: {
        paymentLink: "https://camp.example/member/pay-dues",
        interviewLink: "https://cal.example/interview",
        replyToSchedule: true,
      },
    });

    const templateArgs = mockApplicationStatusEmail.mock.calls[0]?.[0] as {
      paymentLink?: string;
      interviewLink?: string;
      replyToSchedule?: boolean;
    };
    expect(templateArgs.paymentLink).toBe("https://camp.example/member/pay-dues");
    expect(templateArgs.interviewLink).toBe("https://cal.example/interview");
    expect(templateArgs.replyToSchedule).toBe(true);
  });

  it("omits paymentLink from the template when extras are not passed", async () => {
    await sendApplicantStatusEmail({
      to: "member@example.com",
      memberId: "member-1",
      orgId: "org-1",
      firstName: "Sam",
      status: "approved",
      templateId: "application_status_approved",
      templateVars: { firstName: "Sam" },
      defaultSubject: "You're approved!",
      emailType: "application_approved",
    });

    const templateArgs = mockApplicationStatusEmail.mock.calls[0]?.[0] as {
      paymentLink?: string;
      interviewLink?: string;
    };
    expect(templateArgs.paymentLink).toBeUndefined();
    expect(templateArgs.interviewLink).toBeUndefined();
  });

  it("passes instagramHandle and classifiedsUrl as undefined when unset", async () => {
    await sendApplicantStatusEmail({
      to: "member@example.com",
      memberId: "member-1",
      orgId: "org-1",
      firstName: "Sam",
      status: "approved",
      templateId: "application_status_approved",
      templateVars: { firstName: "Sam" },
      defaultSubject: "You're approved!",
      emailType: "application_approved",
    });

    const templateArgs = mockApplicationStatusEmail.mock.calls[0]?.[0] as {
      instagramHandle?: string;
      classifiedsUrl?: string;
    };
    expect(templateArgs.instagramHandle).toBeUndefined();
    expect(templateArgs.classifiedsUrl).toBeUndefined();
  });
});
