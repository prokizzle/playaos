import { beforeEach, describe, expect, it, vi } from "vitest";

const mockGetEmailSendProps = vi.hoisted(() => vi.fn());
const mockGetOrgName = vi.hoisted(() => vi.fn());
const mockSendEmail = vi.hoisted(() => vi.fn());
const mockApplicationStatusEmail = vi.hoisted(() => vi.fn(() => "mocked-email"));

vi.mock("@playa-os/portal-data/email/email-content", () => ({
  getEmailSendProps: (...a: unknown[]) => mockGetEmailSendProps(...a),
}));

vi.mock("@playa-os/portal-data/config/org-branding", () => ({
  getOrgName: (...a: unknown[]) => mockGetOrgName(...a),
}));

vi.mock("@playa-os/portal-data/email/client", () => ({
  sendEmail: (...a: unknown[]) => mockSendEmail(...a),
}));

vi.mock("@playa-os/portal-data/email/templates/application-status", () => ({
  ApplicationStatusEmail: (...a: unknown[]) => mockApplicationStatusEmail(...a),
}));

import { sendApplicantStatusEmail } from "./notifications";

describe("sendApplicantStatusEmail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockGetOrgName.mockResolvedValue("BRC Pickleball Club");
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
      templateId: "application_approved",
      templateVars: { firstName: "Sam" },
      defaultSubject: "You're approved!",
      emailType: "application_approved",
    });

    expect(mockGetEmailSendProps).toHaveBeenCalledWith(
      "application_approved",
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
});
