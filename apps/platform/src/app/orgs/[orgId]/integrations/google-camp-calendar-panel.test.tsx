import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { GoogleCampCalendarPanel } from "./google-camp-calendar-panel";

describe("GoogleCampCalendarPanel", () => {
  it("shows a Connect button when not connected", () => {
    render(
      <GoogleCampCalendarPanel
        orgId="org-1"
        connected={false}
        calendarName={null}
        actions={{
          pickOrgCampCalendar: vi.fn(),
          disconnectOrgGoogle: vi.fn(),
          listOrgWritableCalendars: vi.fn(),
        }}
      />,
    );
    expect(screen.getByRole("link", { name: /connect google/i })).toHaveAttribute(
      "href",
      "/orgs/org-1/integrations/google/connect",
    );
  });

  it("lists calendars and picks one when connected", async () => {
    const pickOrgCampCalendar = vi.fn().mockResolvedValue({ success: true });
    const listOrgWritableCalendars = vi
      .fn()
      .mockResolvedValue({ success: true, calendars: [{ id: "cal-1", summary: "Camp Cal" }] });

    render(
      <GoogleCampCalendarPanel
        orgId="org-1"
        connected={true}
        calendarName={null}
        actions={{
          pickOrgCampCalendar,
          disconnectOrgGoogle: vi.fn(),
          listOrgWritableCalendars,
        }}
      />,
    );

    fireEvent.click(screen.getByRole("button", { name: /choose calendar/i }));
    await waitFor(() => expect(listOrgWritableCalendars).toHaveBeenCalledWith("org-1"));

    fireEvent.click(await screen.findByRole("button", { name: /^Camp Cal$/ }));
    await waitFor(() => expect(pickOrgCampCalendar).toHaveBeenCalledWith("org-1", "cal-1", "Camp Cal"));
  });

  it("disconnects when connected", async () => {
    const disconnectOrgGoogle = vi.fn().mockResolvedValue({ success: true });
    render(
      <GoogleCampCalendarPanel
        orgId="org-1"
        connected={true}
        calendarName="Camp Cal"
        actions={{
          pickOrgCampCalendar: vi.fn(),
          disconnectOrgGoogle,
          listOrgWritableCalendars: vi.fn(),
        }}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /disconnect/i }));
    await waitFor(() => expect(disconnectOrgGoogle).toHaveBeenCalledWith("org-1"));
  });

  it("re-enables the buttons when an action throws", async () => {
    const listOrgWritableCalendars = vi.fn().mockRejectedValue(new Error("boom"));
    render(
      <GoogleCampCalendarPanel
        orgId="org-1"
        connected={true}
        calendarName={null}
        actions={{
          pickOrgCampCalendar: vi.fn(),
          disconnectOrgGoogle: vi.fn(),
          listOrgWritableCalendars,
        }}
      />,
    );

    const chooseButton = screen.getByRole("button", { name: /choose calendar/i });
    fireEvent.click(chooseButton);
    await waitFor(() => expect(listOrgWritableCalendars).toHaveBeenCalledWith("org-1"));

    // busy must reset to false even though the action threw — button stays clickable.
    await waitFor(() => expect(chooseButton).not.toBeDisabled());
  });
});
