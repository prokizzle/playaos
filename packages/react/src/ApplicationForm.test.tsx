import type { ComponentProps } from "react";

import type { Commitment, PlayaOSClient } from "@playaos/api-client";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ApplicationForm } from "./ApplicationForm.js";
import { PlayaOSProvider } from "./provider.js";

function makeClient(
  create = vi.fn().mockResolvedValue({ applicationId: "app-1", status: "submitted" }),
  commitmentDefs: Commitment[] = [],
) {
  const list = vi.fn().mockResolvedValue({ commitments: commitmentDefs });
  return {
    create,
    list,
    client: { applications: { create }, commitments: { list } } as unknown as PlayaOSClient,
  };
}

function renderForm(props: Partial<ComponentProps<typeof ApplicationForm>> = {}, commitmentDefs: Commitment[] = []) {
  const { create, list, client } = makeClient(undefined, commitmentDefs);
  const onSubmitted = vi.fn();
  const result = render(
    <PlayaOSProvider client={client}>
      <ApplicationForm orgId="camp-1" onSubmitted={onSubmitted} {...props} />
    </PlayaOSProvider>,
  );
  return { create, list, onSubmitted, ...result };
}

function next() {
  fireEvent.click(screen.getByRole("button", { name: /next/i }));
}

// Walk steps 0→3 with valid input, landing on step 4 (Build & Strike + commitments).
function fillToStep4() {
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
}

// Walk steps 0→4 (build/strike default to "No" — valid as-is), landing on step 5.
// Awaits the commitments query so step-4 Next isn't disabled mid-load.
async function fillThroughStep4() {
  fillToStep4();
  await waitFor(() => {
    const btn = screen.getByRole("button", { name: /next/i }) as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
  });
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
    await fillThroughStep4();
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

  it("reads commitments for eventId and submits it as event_id", async () => {
    const defs: Commitment[] = [
      {
        id: "c-early",
        name: "early",
        displayName: "Early arrival",
        description: null,
        dataType: "boolean",
        minValue: null,
        maxValue: null,
      },
    ];
    const { create, list } = renderForm({ eventId: "ev-1" }, defs);
    fillToStep4();
    await screen.findByRole("checkbox", { name: "Early arrival" });
    expect(list).toHaveBeenCalledWith(expect.objectContaining({ eventId: "ev-1" }));
    next();

    fireEvent.change(screen.getByLabelText(/why do you want to join/i), {
      target: { value: "I want to contribute shifts, help build, and live the principles on the playa." },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /10 principles/i }));
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0].event_id).toBe("ev-1");
  });

  it("renders org commitments in step 4 and submits them in the payload", async () => {
    const defs: Commitment[] = [
      {
        id: "c-shifts",
        name: "shifts",
        displayName: "Shifts",
        description: null,
        dataType: "integer",
        minValue: 2,
        maxValue: 6,
      },
      {
        id: "c-early",
        name: "early",
        displayName: "Early arrival",
        description: null,
        dataType: "boolean",
        minValue: null,
        maxValue: null,
      },
    ];
    const { create } = renderForm({}, defs);
    fillToStep4();

    // Commitment fields appear once the definitions resolve.
    const shifts = await screen.findByLabelText("Shifts");
    fireEvent.change(shifts, { target: { value: "4" } });
    fireEvent.click(screen.getByRole("checkbox", { name: "Early arrival" }));
    next();

    fireEvent.change(screen.getByLabelText(/why do you want to join/i), {
      target: { value: "I want to contribute shifts, help build, and live the principles on the playa." },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /10 principles/i }));
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));

    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0].commitments).toEqual({ "c-shifts": 4, "c-early": true });
  });

  it("blocks leaving step 4 when an integer commitment is out of range", async () => {
    const defs: Commitment[] = [
      {
        id: "c-shifts",
        name: "shifts",
        displayName: "Shifts",
        description: null,
        dataType: "integer",
        minValue: 2,
        maxValue: 6,
      },
    ];
    const { create } = renderForm({}, defs);
    fillToStep4();

    const shifts = await screen.findByLabelText("Shifts");
    fireEvent.change(shifts, { target: { value: "9" } }); // above max
    next();

    expect(screen.getByText(/Shifts must be 6 or less/i)).toBeTruthy();
    // still on step 4 (Build & Strike heading present), not submitted
    expect(screen.getByText("Build & Strike")).toBeTruthy();
    expect(create).not.toHaveBeenCalled();
  });

  it("truncates a typed decimal on an integer commitment instead of rejecting it", async () => {
    // Pins the intent of Math.trunc in the integer branch: a typed decimal is coerced
    // to a whole number, so the field never holds a value validateCommitment would
    // refuse with a "must be a whole number" error the user cannot act on (the spinner
    // only steps by 1, so only typed decimals reach this path).
    const defs: Commitment[] = [
      {
        id: "c-shifts",
        name: "shifts",
        displayName: "Shifts",
        description: null,
        dataType: "integer",
        minValue: 2,
        maxValue: 6,
      },
    ];
    renderForm({}, defs);
    fillToStep4();

    const shifts = (await screen.findByLabelText("Shifts")) as HTMLInputElement;
    fireEvent.change(shifts, { target: { value: "4.7" } });
    expect(shifts.value).toBe("4");

    // and the truncated value is accepted by validation rather than flagged
    next();
    expect(screen.queryByText(/whole number/i)).toBeNull();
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
      <PlayaOSProvider client={makeClient(create).client}>
        <ApplicationForm orgId="camp-1" />
      </PlayaOSProvider>,
    );
    await fillThroughStep4();
    fireEvent.change(screen.getByLabelText(/why do you want to join/i), {
      target: { value: "Plenty to say here about why I want to join this camp and contribute right now." },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /10 principles/i }));
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Network down"));
  });

  it("sends a new submission_id when the answers change after a failed attempt (playa-0i3qp.11.76)", async () => {
    // Reusing a key with different answers is a 409 submission_conflict, so an edit needs a new key.
    const create = vi
      .fn()
      .mockRejectedValueOnce(new Error("Network down"))
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValueOnce({ applicationId: "app-1", status: "pending" });
    render(
      <PlayaOSProvider client={makeClient(create).client}>
        <ApplicationForm orgId="camp-1" />
      </PlayaOSProvider>,
    );
    await fillThroughStep4();
    const why = screen.getByLabelText(/why do you want to join/i);
    fireEvent.change(why, {
      target: { value: "Plenty to say here about why I want to join this camp and contribute right now." },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /10 principles/i }));
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Network down"));

    fireEvent.change(why, {
      target: { value: "Edited: plenty to say about why I want to join this camp and contribute right now." },
    });
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    await waitFor(() =>
      expect((screen.getByRole("button", { name: /submit/i }) as HTMLButtonElement).disabled).toBe(false),
    );
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(3));

    const [first, edited, retried] = create.mock.calls.map(
      ([payload]) => (payload as { submission_id?: string }).submission_id,
    );
    expect(edited).not.toBe(first);
    expect(retried).toBe(edited);
  });

  it("sends a new submission_id when the event changes after a failed attempt (playa-0i3qp.11.3.20)", async () => {
    // The receipt hashes event_id, so reusing event A's key for event B would be a 409 submission_conflict.
    const create = vi
      .fn()
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValueOnce({ applicationId: "app-1", status: "pending" });
    const { client } = makeClient(create);
    const { rerender } = render(
      <PlayaOSProvider client={client}>
        <ApplicationForm orgId="camp-1" eventId="ev-a" />
      </PlayaOSProvider>,
    );
    await fillThroughStep4();
    fireEvent.change(screen.getByLabelText(/why do you want to join/i), {
      target: { value: "Plenty to say here about why I want to join this camp and contribute right now." },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /10 principles/i }));
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Network down"));

    rerender(
      <PlayaOSProvider client={client}>
        <ApplicationForm orgId="camp-1" eventId="ev-b" />
      </PlayaOSProvider>,
    );
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));

    const [first, second] = create.mock.calls.map(
      ([payload]) => payload as { submission_id?: string; event_id?: string },
    );
    expect(first.event_id).toBe("ev-a");
    expect(second.event_id).toBe("ev-b");
    expect(second.submission_id).not.toBe(first.submission_id);
  });

  it("sends one submission_id per form and reuses it on retry (playa-0i3qp.11.76)", async () => {
    const create = vi
      .fn()
      .mockRejectedValueOnce(new Error("Network down"))
      .mockResolvedValueOnce({ applicationId: "app-1", status: "pending" });
    render(
      <PlayaOSProvider client={makeClient(create).client}>
        <ApplicationForm orgId="camp-1" />
      </PlayaOSProvider>,
    );
    await fillThroughStep4();
    fireEvent.change(screen.getByLabelText(/why do you want to join/i), {
      target: { value: "Plenty to say here about why I want to join this camp and contribute right now." },
    });
    fireEvent.click(screen.getByRole("checkbox", { name: /10 principles/i }));
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));
    await waitFor(() => expect(screen.getByRole("alert").textContent).toContain("Network down"));
    fireEvent.click(screen.getByRole("button", { name: /submit/i }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));

    const [first, second] = create.mock.calls.map(([payload]) => (payload as { submission_id?: string }).submission_id);
    expect(first).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(second).toBe(first);
  });
});
