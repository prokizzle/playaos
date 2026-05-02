import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { Field, fieldMessageId } from "./Field";

describe("Field (headless)", () => {
  it("renders the label associated with the input via htmlFor", () => {
    render(
      <Field htmlFor="email" label="Email">
        <input id="email" name="email" />
      </Field>,
    );
    const input = screen.getByLabelText("Email");
    expect(input).toBe(document.getElementById("email"));
  });

  it("renders helper text below the input when no error is present", () => {
    render(
      <Field htmlFor="x" label="X" helper="Optional helper">
        <input id="x" />
      </Field>,
    );
    expect(screen.getByText("Optional helper")).toBeInTheDocument();
  });

  it("error replaces helper entirely (avoids stale guidance under a validation message)", () => {
    render(
      <Field htmlFor="x" label="X" helper="Optional helper" error="Required">
        <input id="x" />
      </Field>,
    );
    expect(screen.queryByText("Optional helper")).not.toBeInTheDocument();
    expect(screen.getByText("Required")).toBeInTheDocument();
  });

  it("renders no message paragraph when neither helper nor error is set", () => {
    const { container } = render(
      <Field htmlFor="x" label="X">
        <input id="x" />
      </Field>,
    );
    // The Field structure should be: fieldset > [label, input] — no <p>
    expect(container.querySelector("p")).toBeNull();
  });

  it("gives the message paragraph a stable id derived from htmlFor (for aria-describedby wiring)", () => {
    // Consumers wire `aria-describedby={fieldMessageId(htmlFor)}` on their
    // input so AT announces the error/helper when the field is focused.
    // Pin both the helper id, derived directly from `htmlFor`.
    const { container } = render(
      <Field htmlFor="email" label="Email" error="Required">
        <input id="email" />
      </Field>,
    );
    const message = container.querySelector("p");
    expect(message).not.toBeNull();
    expect(message?.id).toBe(fieldMessageId("email"));
    expect(message?.id).toBe("email-message");
  });
});
