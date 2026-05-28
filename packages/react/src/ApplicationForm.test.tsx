import type { ComponentProps } from "react";

import type { PlayaOSClient } from "@playaos/api-client";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ApplicationForm } from "./ApplicationForm.js";
import { PlayaOSProvider } from "./provider.js";

function makeClient(create = vi.fn().mockResolvedValue({ applicationId: "app-1", status: "submitted" })) {
  return { create, client: { applications: { create } } as unknown as PlayaOSClient };
}

function renderForm(props: Partial<ComponentProps<typeof ApplicationForm>> = {}) {
  const { create, client } = makeClient();
  const onSubmitted = vi.fn();
  const result = render(
    <PlayaOSProvider client={client}>
      <ApplicationForm orgId="camp-1" onSubmitted={onSubmitted} {...props} />
    </PlayaOSProvider>,
  );
  return { create, onSubmitted, ...result };
}

function next() {
  fireEvent.click(screen.getByRole("button", { name: /next/i }));
}

// Walk steps 0→4 with valid input so tests can focus on the step under test.
function fillThroughStep4() {
  fireEvent.click(screen.getByRole("checkbox", { name: /participation expectations/i }));
  next();
  fireEvent.change(screen.getByLabelText("First Name"), { target: { value: "Jane" } });
  fireEvent.change(screen.getByLabelText("Last Name"), { target: { value: "Doe" } });
  fireEvent.change(screen.getByLabelText("Email"), { target: { value: "jane@example.com" } });
  fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "5551234567" } });
  fireEvent.change(screen.getByLabelText("Birthday"), { target: { value: "1995-06-15" } });
  fireEvent.change(screen.getByLabelText("Where are you from?"), { target: { value: "San Francisco, CA" } });
  next();
  fireEvent.change(screen.getByLabelText("How did you hear about us?"), { target: { value: "From a friend" } });
  fireEvent.click(screen.getByRole("radio", { name: "No" }));
  next();
  fireEvent.click(screen.getByRole("radio", { name: "Car" }));
  fireEvent.click(screen.getByRole("radio", { name: /i have a ticket/i }));
  next();
  // step 4 build/strike default to "No" — valid as-is
  next();
}

describe("ApplicationForm", () => {
  it("blocks advancing past step 0 until the acknowledgment is checked", () => {
    renderForm();
    next();
    expect(screen.getByText(/acknowledge the expectations/i)).toBeTruthy();
    // still on step 0
    expect(screen.getByText("Before you apply")).toBeTruthy();
  });

  it("submits the full application and reports the result", async () => {
    const { create, onSubmitted } = renderForm();
    fillThroughStep4();
    fireEvent.change(screen.getByLabelText(/why do you want to join/i), {
      target: { value: "I have always wanted to experience the art, community, and radical self-expression." },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /10 principles/i }));
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    const payload = create.mock.calls[0][0];
    expect(payload).toMatchObject({
      first_name: "Jane",
      email: "jane@example.com",
      burning_man_before: "no",
      shelter_type: "car",
      ticket_status: "have_ticket",
      acknowledged_expectations: true,
      agrees_to_principles: true,
    });
    await waitFor(() => expect(onSubmitted).toHaveBeenCalledWith({ applicationId: "app-1", status: "submitted" }));
    expect(screen.getByText("Application submitted")).toBeTruthy();
  });

  it("reveals conditional fields based on prior answers", () => {
    renderForm();
    fireEvent.click(screen.getByRole("checkbox", { name: /participation expectations/i }));
    next();
    fireEvent.change(screen.getByLabelText("First Name"), { target: { value: "A" } });
    fireEvent.change(screen.getByLabelText("Last Name"), { target: { value: "B" } });
    fireEvent.change(screen.getByLabelText("Email"), { target: { value: "a@b.com" } });
    fireEvent.change(screen.getByLabelText("Phone"), { target: { value: "5551234567" } });
    fireEvent.change(screen.getByLabelText("Birthday"), { target: { value: "1990-01-01" } });
    fireEvent.change(screen.getByLabelText("Where are you from?"), { target: { value: "Reno" } });
    next();
    // burning_man_before = yes reveals the years field
    fireEvent.change(screen.getByLabelText("How did you hear about us?"), { target: { value: "online" } });
    fireEvent.click(screen.getByRole("radio", { name: "Yes" }));
    expect(screen.getByLabelText(/which years/i)).toBeTruthy();
    next();
    // shelter_type = shiftpod reveals shelter_mates
    fireEvent.click(screen.getByRole("radio", { name: /shiftpod/i }));
    expect(screen.getByLabelText(/who's sharing your shelter/i)).toBeTruthy();
  });

  it("applies theme tokens as CSS custom properties on the root", () => {
    const { container } = render(
      <PlayaOSProvider client={makeClient().client}>
        <ApplicationForm orgId="camp-1" theme={{ primary: "#123456" }} />
      </PlayaOSProvider>,
    );
    const root = container.querySelector(".playaos-af") as HTMLElement;
    expect(root.style.getPropertyValue("--paf-primary")).toBe("#123456");
    expect(root.getAttribute("data-org-id")).toBe("camp-1");
  });

  it("surfaces a submission error", async () => {
    const create = vi.fn().mockRejectedValue(new Error("Network down"));
    render(
      <PlayaOSProvider client={{ applications: { create } } as unknown as PlayaOSClient}>
        <ApplicationForm orgId="camp-1" />
      </PlayaOSProvider>,
    );
    fillThroughStep4();
    fireEvent.change(screen.getByLabelText(/why do you want to join/i), {
      target: { value: "Plenty to say here about why I want to join this camp and contribute right now." },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /10 principles/i }));
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Network down"));
  });
});
