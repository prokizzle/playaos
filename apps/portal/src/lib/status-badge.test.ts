import { describe, expect, it } from "vitest";

import {
  BADGE_FALLBACK,
  COMMON_STATUS_COLORS,
  createStatusColor,
  createStatusLabel,
  humanizeStatus,
} from "./status-badge";

describe("humanizeStatus", () => {
  it("title-cases snake_case tokens", () => {
    expect(humanizeStatus("invite_sent")).toBe("Invite Sent");
    expect(humanizeStatus("some_new_status")).toBe("Some New Status");
  });

  it("title-cases kebab-case tokens", () => {
    expect(humanizeStatus("need-pass")).toBe("Need Pass");
  });

  it("title-cases a single word", () => {
    expect(humanizeStatus("pending")).toBe("Pending");
  });
});

describe("createStatusLabel", () => {
  const getLabel = createStatusLabel({ active: "Active", invite_sent: "Invite Sent" });

  it("returns the mapped label", () => {
    expect(getLabel("active")).toBe("Active");
  });

  it("falls back to humanizeStatus for unmapped values", () => {
    expect(getLabel("camp_lead")).toBe("Camp Lead");
  });
});

describe("createStatusColor", () => {
  const getColor = createStatusColor({ paid: "badge-success", pending: "badge-warning" });

  it("returns the mapped color", () => {
    expect(getColor("paid")).toBe("badge-success");
  });

  it("returns the fallback for unmapped values", () => {
    expect(getColor("unknown")).toBe(BADGE_FALLBACK);
  });

  it("returns the fallback for null/undefined/empty", () => {
    expect(getColor(null)).toBe(BADGE_FALLBACK);
    expect(getColor(undefined)).toBe(BADGE_FALLBACK);
    expect(getColor("")).toBe(BADGE_FALLBACK);
  });

  it("honors a custom fallback", () => {
    const withFallback = createStatusColor({ paid: "badge-success" }, "badge-neutral");
    expect(withFallback("missing")).toBe("badge-neutral");
  });

  it("treats an empty-string mapped color as a fallback", () => {
    const getColor = createStatusColor({ paid: "" });
    expect(getColor("paid")).toBe(BADGE_FALLBACK);
  });
});

describe("COMMON_STATUS_COLORS", () => {
  it("keeps success-family tokens consistent", () => {
    expect(COMMON_STATUS_COLORS.active).toBe("badge-success");
    expect(COMMON_STATUS_COLORS.approved).toBe("badge-success");
    expect(COMMON_STATUS_COLORS.paid).toBe("badge-success");
  });
});
