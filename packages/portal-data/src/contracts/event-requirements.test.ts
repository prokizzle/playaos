import { describe, expect, it } from "vitest";

import {
  eventRequirementCompletionCreateSchema,
  eventRequirementCompletionSchema,
  eventRequirementCreateSchema,
  eventRequirementSchema,
} from "./event-requirements";

const orgId = "00000000-0000-4000-8000-000000000001";
const eventId = "00000000-0000-4000-8000-000000000002";
const requirementId = "00000000-0000-4000-8000-000000000003";
const profileId = "00000000-0000-4000-8000-000000000004";

describe("event requirement contracts", () => {
  it("defaults event-specific requirement snapshots independently", () => {
    expect(eventRequirementCreateSchema.parse({ eventId, title: "Read the safety guide" })).toEqual({
      eventId,
      templateItemId: null,
      title: "Read the safety guide",
      description: null,
      required: true,
      firstTimerOnly: false,
      completionMode: "self_attest",
      templateVersion: 1,
      sortOrder: 0,
    });
    expect(
      eventRequirementCreateSchema.parse({ eventId, title: "Optional orientation", required: false }).required,
    ).toBe(false);
  });

  it("validates persisted requirement and completion evidence", () => {
    expect(
      eventRequirementSchema.safeParse({
        id: requirementId,
        orgId,
        eventId,
        templateItemId: null,
        title: "Orientation",
        description: null,
        required: true,
        firstTimerOnly: true,
        completionMode: "admin_confirm",
        templateVersion: 2,
        sortOrder: 0,
      }).success,
    ).toBe(true);
    expect(
      eventRequirementCompletionCreateSchema.safeParse({
        requirementId,
        profileId,
        requirementVersion: 2,
      }).success,
    ).toBe(true);
    expect(
      eventRequirementCompletionSchema.safeParse({
        eventId,
        requirementId,
        profileId,
        completedByProfileId: profileId,
        requirementVersion: 2,
        completedAt: "2027-06-01T12:00:00Z",
      }).success,
    ).toBe(true);
  });

  it("rejects invalid snapshots, versions and client-supplied actor metadata", () => {
    expect(eventRequirementCreateSchema.safeParse({ eventId, title: "  " }).success).toBe(false);
    expect(
      eventRequirementCompletionCreateSchema.safeParse({ requirementId, profileId, requirementVersion: 0 }).success,
    ).toBe(false);
    expect(
      eventRequirementCompletionCreateSchema.safeParse({
        requirementId,
        profileId,
        requirementVersion: 1,
        completedByProfileId: profileId,
      }).success,
    ).toBe(false);
  });
});
