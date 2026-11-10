import { render } from "@react-email/render";
import { describe, expect, it } from "vitest";

import type { EmailTemplateContent } from "@/lib/storyblok/email-content";

import { ShiftAssignmentNotificationEmail } from "./shift-assignment-notification";

const oneShift = [
  {
    shiftType: "Kitchen",
    shiftDate: "2026-08-25",
    startTime: "10:00 AM",
    endTime: "12:00 PM",
  },
];

const multipleShifts = [
  ...oneShift,
  {
    shiftType: "Setup",
    shiftDate: "2026-08-26",
    startTime: "8:00 AM",
    endTime: "10:00 AM",
  },
];

describe("ShiftAssignmentNotificationEmail — default path", () => {
  it("renders singular shift count in preview text", async () => {
    const html = await render(<ShiftAssignmentNotificationEmail firstName="Waffle" shifts={oneShift} />);
    // Singular: "Your 1 shift assignment for Burning Man"
    expect(html).toContain("Your 1 shift assignment for");
  });

  it("renders plural shift count in preview text", async () => {
    const html = await render(<ShiftAssignmentNotificationEmail firstName="Waffle" shifts={multipleShifts} />);
    // Plural: "Your 2 shift assignments for Burning Man"
    expect(html).toContain("Your 2 shift assignments for");
  });

  it("renders default portal URL when not provided", async () => {
    const html = await render(<ShiftAssignmentNotificationEmail firstName="Waffle" shifts={oneShift} />);
    expect(html).toContain("https://waffles.camp/member/shifts");
  });

  it("uses custom portalUrl when provided", async () => {
    const html = await render(
      <ShiftAssignmentNotificationEmail firstName="Waffle" shifts={oneShift} portalUrl="https://custom.test/shifts" />,
    );
    expect(html).toContain("https://custom.test/shifts");
  });

  it("renders all shift details", async () => {
    const html = await render(<ShiftAssignmentNotificationEmail firstName="Waffle" shifts={oneShift} />);
    expect(html).toContain("Kitchen");
    expect(html).toContain("2026-08-25");
    expect(html).toContain("10:00 AM");
  });

  it("hides role label when role is 'volunteer'", async () => {
    const shifts = [{ ...oneShift[0], role: "volunteer" }];
    const html = await render(<ShiftAssignmentNotificationEmail firstName="Waffle" shifts={shifts} />);
    // Should NOT show role badge
    expect(html).not.toContain("(Lead)");
  });

  it("renders formatted role label when role is non-volunteer", async () => {
    const shifts = [{ ...oneShift[0], role: "lead" }];
    const html = await render(<ShiftAssignmentNotificationEmail firstName="Waffle" shifts={shifts} />);
    expect(html).toContain("Lead");
  });

  it("formats role 'grill_master' as 'Grill Master'", async () => {
    const shifts = [{ ...oneShift[0], role: "grill_master" }];
    const html = await render(<ShiftAssignmentNotificationEmail firstName="Waffle" shifts={shifts} />);
    expect(html).toContain("Grill Master");
  });

  it("formats role 'batter_maker' as 'Batter Maker'", async () => {
    const shifts = [{ ...oneShift[0], role: "batter_maker" }];
    const html = await render(<ShiftAssignmentNotificationEmail firstName="Waffle" shifts={shifts} />);
    expect(html).toContain("Batter Maker");
  });

  it("falls back to raw role string for unknown roles", async () => {
    const shifts = [{ ...oneShift[0], role: "unknown_role" }];
    const html = await render(<ShiftAssignmentNotificationEmail firstName="Waffle" shifts={shifts} />);
    expect(html).toContain("unknown_role");
  });

  it.each([
    ["fluffer", "Fluffer"],
    ["water", "Water"],
    ["pump_trucks", "Pump Trucks"],
    ["placement", "Placement"],
    ["power_hookup", "Power Hookup"],
    ["burn_barrel", "Burn Barrel"],
    ["compost_recycling", "Compost/Recycling"],
  ])("formats role '%s' as '%s'", async (role, expectedLabel) => {
    const shifts = [{ ...oneShift[0], role }];
    const html = await render(<ShiftAssignmentNotificationEmail firstName="Waffle" shifts={shifts} />);
    expect(html).toContain(expectedLabel);
  });
});

describe("ShiftAssignmentNotificationEmail — CMS content path", () => {
  const baseContent: EmailTemplateContent = {
    subject: "Your shifts",
    previewText: "Shift assignments",
    heading: "Shifts for {{firstName}}",
    body: "",
    signOff: "",
    signOffName: "",
    ctaText: "",
    ctaUrl: "",
  };

  it("interpolates firstName into heading", async () => {
    const html = await render(
      <ShiftAssignmentNotificationEmail firstName="Waffle" shifts={oneShift} content={baseContent} />,
    );
    expect(html).toContain("Shifts for Waffle");
  });

  it("renders default 'Hi {firstName}' when content body is null", async () => {
    const html = await render(
      <ShiftAssignmentNotificationEmail firstName="Waffle" shifts={oneShift} content={baseContent} />,
    );
    expect(html).toMatch(/Hi.*Waffle/);
  });

  it("renders CMS body when content.body provided", async () => {
    const html = await render(
      <ShiftAssignmentNotificationEmail
        firstName="Waffle"
        shifts={oneShift}
        content={{ ...baseContent, body: "Custom body {{firstName}}" }}
      />,
    );
    expect(html).toContain("Custom body Waffle");
  });

  it("renders signOff with name when both provided", async () => {
    const html = await render(
      <ShiftAssignmentNotificationEmail
        firstName="Waffle"
        shifts={oneShift}
        content={{ ...baseContent, signOff: "Cheers,", signOffName: "Rowan" }}
      />,
    );
    expect(html).toContain("Cheers,");
    expect(html).toContain("Rowan");
  });

  it("renders signOff without name when signOffName missing", async () => {
    const html = await render(
      <ShiftAssignmentNotificationEmail
        firstName="Waffle"
        shifts={oneShift}
        content={{ ...baseContent, signOff: "Thanks,", signOffName: "" }}
      />,
    );
    expect(html).toContain("Thanks,");
  });

  it("renders CTA when both ctaText and ctaUrl provided", async () => {
    const html = await render(
      <ShiftAssignmentNotificationEmail
        firstName="Waffle"
        shifts={oneShift}
        content={{ ...baseContent, ctaText: "Open Portal", ctaUrl: "{{portalUrl}}" }}
      />,
    );
    expect(html).toContain("Open Portal");
  });

  it("hides CTA when only ctaText is set", async () => {
    const html = await render(
      <ShiftAssignmentNotificationEmail
        firstName="Waffle"
        shifts={oneShift}
        content={{ ...baseContent, ctaText: "Open", ctaUrl: "" }}
      />,
    );
    expect(html).not.toContain(">Open<");
  });
});
