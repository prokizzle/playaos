// @vitest-environment jsdom
import type { ReactNode } from "react";

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockPush } = vi.hoisted(() => ({ mockPush: vi.fn() }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: mockPush, refresh: vi.fn() }) }));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    prefetch: _prefetch,
    ...props
  }: {
    children?: ReactNode;
    href: string;
    prefetch?: boolean;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { EventForm, suggestSlug, timezoneOptions } from "./event-form";
import { EMPTY_EVENT_FORM, type EventFormValues } from "./event-form-input";

const EVENT_ID = "22222222-2222-4222-8222-222222222222";
const PUBLISHED: EventFormValues = {
  name: "Regional Burn",
  slug: "regional-2027",
  description: "Bring water",
  location: "Texas",
  startDate: "2027-04-01",
  endDate: "2027-04-05",
  timezone: "America/Chicago",
  registrationMode: "approval",
  capacity: "120",
};

function renderForm(props: Partial<Parameters<typeof EventForm>[0]> = {}) {
  const save = vi.fn().mockResolvedValue({ success: true, data: { id: EVENT_ID, status: "draft" } });
  render(
    <EventForm
      actions={{ save }}
      cancelHref="/admin/events"
      defaultValues={EMPTY_EVENT_FORM}
      mode="create"
      status="draft"
      {...props}
    />,
  );
  return save;
}

function submit() {
  fireEvent.click(screen.getByRole("button", { name: /create draft event|save changes/i }));
}

describe("EventForm", () => {
  beforeEach(() => {
    mockPush.mockReset();
  });

  it("suggests the URL name from the event name until the organizer edits it", () => {
    renderForm();

    fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Love Burn 2027!" } });
    expect((screen.getByLabelText("URL name") as HTMLInputElement).value).toBe("love-burn-2027");

    fireEvent.change(screen.getByLabelText("URL name"), { target: { value: "lb" } });
    fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Something else" } });
    expect((screen.getByLabelText("URL name") as HTMLInputElement).value).toBe("lb");
  });

  it("labels the dates with the chosen timezone", () => {
    renderForm();

    expect(screen.getAllByText("Choose the event timezone below")).toHaveLength(2);
    fireEvent.change(screen.getByLabelText("Timezone"), { target: { value: "America/Los_Angeles" } });
    expect(screen.getAllByText("Local date in America/Los_Angeles")).toHaveLength(2);
  });

  it("submits every field on create and opens the new event", async () => {
    const save = renderForm();

    fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Regional Burn" } });
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2027-04-01" } });
    fireEvent.change(screen.getByLabelText("Timezone"), { target: { value: "America/Chicago" } });
    submit();

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toEqual({
      ...EMPTY_EVENT_FORM,
      name: "Regional Burn",
      slug: "regional-burn",
      startDate: "2027-04-01",
      timezone: "America/Chicago",
    });
    await waitFor(() => expect(mockPush).toHaveBeenCalledWith(`/admin/events/${EVENT_ID}`));
  });

  it("shows field errors from a rejected validation next to their fields", async () => {
    const save = renderForm();
    save.mockResolvedValue({
      success: false,
      code: "VALIDATION",
      error: "End date must be on or after start date",
      fields: { endDate: "End date must be on or after start date", slug: "Enter a URL name for the event" },
    });

    submit();

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getAllByText("End date must be on or after start date")).toHaveLength(2);
    expect(screen.getByText("Enter a URL name for the event")).toBeTruthy();
    expect(screen.getByLabelText("End date").getAttribute("aria-invalid")).toBe("true");
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("keeps what the organizer typed when the save is rejected", async () => {
    const save = renderForm();
    save.mockResolvedValue({ success: false, code: "CONFLICT", error: "That URL name is already in use" });

    fireEvent.change(screen.getByLabelText("Event name"), { target: { value: "Spring Burn" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "Bring shade" } });
    fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Austin" } });
    fireEvent.change(screen.getByLabelText("Start date"), { target: { value: "2027-04-01" } });
    fireEvent.change(screen.getByLabelText("Capacity"), { target: { value: "80" } });
    submit();

    expect(await screen.findByRole("alert")).toBeTruthy();
    // React resets an action form once the transition settles, so assert after the save finishes.
    await screen.findByRole("button", { name: "Create draft event" });
    expect((screen.getByLabelText("Event name") as HTMLInputElement).value).toBe("Spring Burn");
    expect((screen.getByLabelText("Description") as HTMLTextAreaElement).value).toBe("Bring shade");
    expect((screen.getByLabelText("Location") as HTMLInputElement).value).toBe("Austin");
    expect((screen.getByLabelText("Start date") as HTMLInputElement).value).toBe("2027-04-01");
    expect((screen.getByLabelText("Capacity") as HTMLInputElement).value).toBe("80");
    expect((screen.getByLabelText("URL name") as HTMLInputElement).value).toBe("spring-burn");
  });

  it("shows the read-only copy when the event was archived after the form rendered", async () => {
    const save = renderForm({ defaultValues: PUBLISHED, mode: "edit", status: "published" });
    save.mockResolvedValue({ success: false, code: "EVENT_READ_ONLY", error: "This event is archived and read-only" });

    fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Austin" } });
    submit();

    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByText("This event is archived and read-only")).toBeTruthy();
    expect(mockPush).not.toHaveBeenCalled();
  });

  it("locks the URL name, dates and timezone of a published event and leaves them out of the patch", async () => {
    const save = renderForm({ defaultValues: PUBLISHED, mode: "edit", status: "published" });

    for (const label of ["URL name", "Start date", "End date", "Timezone"]) {
      expect((screen.getByLabelText(label) as HTMLInputElement).disabled).toBe(true);
    }
    expect(screen.getByText(/its URL name, dates and timezone can no longer change/)).toBeTruthy();
    expect((screen.getByLabelText("Event name") as HTMLInputElement).disabled).toBe(false);

    fireEvent.change(screen.getByLabelText("Location"), { target: { value: "Austin" } });
    submit();

    await waitFor(() => expect(save).toHaveBeenCalledTimes(1));
    expect(save.mock.calls[0][0]).toEqual({
      name: "Regional Burn",
      description: "Bring water",
      location: "Austin",
      registrationMode: "approval",
      capacity: "120",
    });
  });

  it("shows an archived event read-only with no way to save", () => {
    renderForm({ defaultValues: PUBLISHED, mode: "edit", status: "archived", cancelHref: `/admin/events/${EVENT_ID}` });

    expect(screen.getByText("Archived events are read-only.")).toBeTruthy();
    // The form's fieldset disables every control, which the :disabled selector reflects.
    expect(screen.getByLabelText("Event name").matches(":disabled")).toBe(true);
    expect(screen.getByLabelText("Capacity").matches(":disabled")).toBe(true);
    expect(screen.queryByRole("button", { name: /save changes/i })).toBeNull();
    expect(screen.getByRole("link", { name: "Back to event" }).getAttribute("href")).toBe(`/admin/events/${EVENT_ID}`);
  });
});

describe("suggestSlug", () => {
  it.each([
    ["Burning Man 2027", "burning-man-2027"],
    ["  Fête --- d'été  ", "fete-d-ete"],
    ["!!!", ""],
  ])("turns %j into %j", (name, slug) => {
    expect(suggestSlug(name)).toBe(slug);
  });
});

describe("timezoneOptions", () => {
  it("offers UTC, which Intl.supportedValuesOf leaves out, exactly once", () => {
    expect(timezoneOptions("").filter((zone) => zone === "UTC")).toHaveLength(1);
    expect(timezoneOptions("UTC").filter((zone) => zone === "UTC")).toHaveLength(1);
  });

  it("keeps a stored zone the runtime does not list, once", () => {
    const zones = timezoneOptions("Asia/Calcutta");
    expect(zones.filter((zone) => zone === "Asia/Calcutta")).toHaveLength(1);
    expect(zones).toContain("UTC");
  });
});
