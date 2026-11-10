import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { DirectoryProfileCard, Field, Input, PlanLimitAlert } from "./index.js";

/**
 * The kit tier's whole job is to re-skin `@playaos/ui-default` with PlayaOS tokens
 * (ADR-005/006). Each of these components is a thin wrapper whose only behaviour is
 * "apply the brand classes, and merge — not replace — whatever the caller passed".
 *
 * That contract had no tests, so a wrapper that dropped its `className` prop, or whose
 * `cn()` call was reordered so the caller's class lost the merge, would ship silently:
 * every consumer would still render, just unbranded or unstyleable.
 */

/** Every DirectoryProfileCard field is required; only the name matters to these assertions. */
const directoryProfile = {
  name: "Ada Member",
  profilePhotoPath: null,
  gravatarUrl: null,
  bio: null,
  homeCity: null,
  adminTitle: null,
  role: null,
  customFields: null,
  isAttendingThisYear: null,
  yearJoined: null,
  yearsAttended: null,
  arrivalDate: null,
  departureDate: null,
  socialMedia: null,
  showSocialsInDirectory: null,
};

/** Brand classes are applied via CSS custom properties, so assert on the token names. */
function classesOf(el: Element | null): string {
  return el?.getAttribute("class") ?? "";
}

describe("branded wrappers keep the caller's className", () => {
  it("PlanLimitAlert merges a caller class alongside the brand tokens", () => {
    const { container } = render(
      <PlanLimitAlert noun="members" maxAllowed={50} planName="Camp" isSuperAdmin={false} className="caller-class" />,
    );

    const branded = container.querySelector(".caller-class");
    expect(branded, "the caller's className must survive the cn() merge").not.toBeNull();
    expect(classesOf(branded)).toContain("--playaos-color-primary");
  });

  it("DirectoryProfileCard merges a caller class alongside the brand tokens", () => {
    const { container } = render(<DirectoryProfileCard {...directoryProfile} className="caller-class" />);

    const branded = container.querySelector(".caller-class");
    expect(branded, "the caller's className must survive the cn() merge").not.toBeNull();
    // Assert the brand classes too: checking only the caller's class would still pass if the
    // wrapper dropped its PlayaOS tokens, which is the regression this test exists to catch.
    expect(classesOf(branded)).toContain("--playaos-color-border");
    expect(classesOf(branded)).toContain("--playaos-shadow-md");
  });

  // DataTable is deliberately not covered here: it takes a built TanStack table instance, and
  // @tanstack/react-table v9 needs createTableHook/tableFeatures scaffolding to produce one —
  // disproportionate setup for a one-statement branding wrapper. Its own behaviour is covered
  // by the consumers that build real tables.
});

describe("Field error styling", () => {
  /**
   * Field deliberately overrides the error colour to the brand destructive token rather than
   * DaisyUI's `text-error`, because a consumer theme can remap `text-error` out from under us.
   * If that override regresses, the message still renders — just in the wrong colour — which is
   * exactly the kind of change no other test would catch.
   */
  it("renders the error message with the brand destructive token, not text-error", () => {
    const { container, getByText } = render(
      <Field htmlFor="email" label="Email" error="Required">
        <Input id="email" />
      </Field>,
    );

    const message = getByText("Required");
    expect(classesOf(message)).toContain("--playaos-color-destructive");
    expect(container.querySelector(".text-error"), "DaisyUI's text-error must not be used").toBeNull();
  });

  it("renders no error message when the field is valid", () => {
    const { queryByText } = render(
      <Field htmlFor="email" label="Email">
        <Input id="email" />
      </Field>,
    );

    expect(queryByText("Required")).toBeNull();
  });
});
