import { describe, expect, it } from "vitest";

import { presentApplication, presentApplicationAdmin } from "./application-presenter";

describe("presentApplication", () => {
  it("never exposes opaque public receipt keys or payload hashes in member or admin projections", () => {
    const persisted = {
      id: "app-1",
      userId: "user-1",
      orgId: "org-1",
      year: 2030,
      status: "pending",
      createdAt: null,
      updatedAt: null,
      publicSubmissionKey: "e64fc29c-b2f2-4a71-a290-ef0761ebc409",
      publicSubmissionHash: "opaque-server-hash",
      customFields: { brc: { version: 1, name: "Cher" } },
    };
    for (const projection of [presentApplication(persisted), presentApplicationAdmin(persisted)]) {
      expect(projection.customFields).toEqual(persisted.customFields);
      expect(projection).not.toHaveProperty("publicSubmissionKey");
      expect(projection).not.toHaveProperty("publicSubmissionHash");
      expect(JSON.stringify(projection)).not.toContain(persisted.publicSubmissionKey);
      expect(JSON.stringify(projection)).not.toContain(persisted.publicSubmissionHash);
    }
  });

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

  it("admin variant adds phone, referrer, tags, referral, interviewer and reviewedAt (PLA-1269, PLA-1322)", () => {
    const app = {
      id: "app-1",
      userId: "user-1",
      orgId: "org-1",
      status: "approved",
      year: 2026,
      createdAt: null,
      updatedAt: null,
      decision: "approved",
      profile_userId: {
        id: "user-1",
        name: "Ada Lovelace",
        email: "ada@example.com",
        phone: "+15551234567",
        birthday: "1990-05-01",
      },
      profile_referredByUserId: { id: "ref-1", name: "Grace Hopper" },
      socials: "@ada",
      interviewerNotes: [{ interviewer: "Grace", date: "2026-05-01", note: "Strong" }],
      interviewRedFlags: [{ flag: "Timing", logged_by: "Grace", logged_at: "2026-05-01" }],
      tags: ["veteran"],
      referredByUserId: "ref-1",
      assignedInterviewerId: "interviewer-1",
      reviewedAt: "2026-05-02T00:00:00.000Z",
    };

    expect(presentApplicationAdmin(app)).toMatchObject({
      decision: "approved",
      phone: "+15551234567",
      birthday: "1990-05-01",
      referrer: { id: "ref-1", name: "Grace Hopper" },
      socials: "@ada",
      interviewerNotes: [{ interviewer: "Grace", date: "2026-05-01", note: "Strong" }],
      interviewRedFlags: [{ flag: "Timing", logged_by: "Grace", logged_at: "2026-05-01" }],
      tags: ["veteran"],
      referredByUserId: "ref-1",
      assignedInterviewerId: "interviewer-1",
      reviewedAt: "2026-05-02T00:00:00.000Z",
    });

    // No referrer joined → null, not an empty object; absent arrays → [].
    const sparse = presentApplicationAdmin({ ...app, profile_referredByUserId: null, interviewerNotes: null });
    expect(sparse.referrer).toBeNull();
    expect(sparse.interviewerNotes).toEqual([]);

    // The member-scoped shape must never carry the admin-only fields.
    const member = presentApplication(app);
    expect(member).not.toHaveProperty("phone");
    expect(member).not.toHaveProperty("birthday");
    expect(member).not.toHaveProperty("referrer");
    expect(member).not.toHaveProperty("socials");
    expect(member).not.toHaveProperty("interviewerNotes");
    expect(member).not.toHaveProperty("interviewRedFlags");
    expect(member).not.toHaveProperty("tags");
    expect(member).not.toHaveProperty("referredByUserId");
    expect(member).not.toHaveProperty("assignedInterviewerId");
    expect(member).not.toHaveProperty("reviewedAt");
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

describe("admin workflow capability projection", () => {
  const app = {
    id: "app-1",
    userId: "user-1",
    orgId: "org-1",
    status: "pending",
    year: 2027,
    createdAt: null,
    updatedAt: null,
    agreesToPrinciples: true,
  };
  it("defaults to read-only and never exposes capabilities in the member-safe shape", () => {
    expect(presentApplication(app)).not.toHaveProperty("workflowCapabilities");
    expect(presentApplicationAdmin(app).workflowCapabilities.annotations.notes).toBe(false);
  });
  it("projects verified write access without changing member data", () => {
    expect(
      presentApplicationAdmin(app, true).workflowCapabilities.transitions.find((item) => item.to === "approved")
        ?.enabled,
    ).toBe(true);
    expect(
      presentApplicationAdmin({ ...app, agreesToPrinciples: false }, true).workflowCapabilities.transitions.find(
        (item) => item.to === "approved",
      )?.enabled,
    ).toBe(false);
  });
});
