import { describe, expect, it } from "vitest";

import { presentApplication } from "./application-presenter";

describe("presentApplication", () => {
  it("derives profile email and name parts when profile data is joined", () => {
    expect(
      presentApplication({
        id: "app-1",
        userId: "user-1",
        orgId: "org-1",
        status: "pending",
        year: 2026,
        createdAt: null,
        updatedAt: null,
        email: "form@example.com",
        profile_userId: { id: "user-1", name: "Ada Lovelace", email: "profile@example.com", phone: null },
      }),
    ).toMatchObject({
      email: "profile@example.com",
      firstName: "Ada",
      lastName: "Lovelace",
    });
  });

  it("passes through the application form and review fields (PLA-1189)", () => {
    expect(
      presentApplication({
        id: "app-1",
        userId: "user-1",
        orgId: "org-1",
        status: "interview_scheduled",
        year: 2026,
        createdAt: null,
        updatedAt: null,
        draftStep: 3,
        shelterMates: "Two friends",
        ticketStatus: "have_ticket",
        buildAvailable: true,
        strikeHelp: "Yes",
        agreesToPrinciples: true,
        interviewScheduledAt: "2026-05-01T10:00:00.000Z",
        decision: "approved",
        rejectionReason: null,
      }),
    ).toMatchObject({
      draftStep: 3,
      shelterMates: "Two friends",
      ticketStatus: "have_ticket",
      buildAvailable: true,
      strikeHelp: "Yes",
      agreesToPrinciples: true,
      interviewScheduledAt: "2026-05-01T10:00:00.000Z",
      decision: "approved",
      rejectionReason: null,
    });
  });

  it("defaults absent optional fields to null", () => {
    expect(
      presentApplication({
        id: "app-1",
        userId: "user-1",
        orgId: "org-1",
        status: "pending",
        year: 2026,
        createdAt: null,
        updatedAt: null,
      }),
    ).toMatchObject({ draftStep: null, decision: null });
  });
});
