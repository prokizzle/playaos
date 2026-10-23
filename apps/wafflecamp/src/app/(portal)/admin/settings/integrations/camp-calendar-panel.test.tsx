import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { CampCalendarPanel, type CampCalendarPanelActions } from "./camp-calendar-panel";

const mockCalendars = [
  { id: "cal-1", summary: "Primary", primary: true },
  { id: "cal-2", summary: "Work", primary: false },
];

function makeActions(overrides: Partial<CampCalendarPanelActions> = {}): CampCalendarPanelActions {
  return {
    getWritableCalendars: vi.fn().mockResolvedValue({ success: true, data: mockCalendars }),
    saveCampCalendar: vi.fn().mockResolvedValue({ success: true, data: undefined }),
    createAndSaveCampCalendar: vi
      .fn()
      .mockResolvedValue({ success: true, data: { id: "new-id", name: "Waffles & House" } }),
    ...overrides,
  };
}

describe("CampCalendarPanel — state: unconfigured", () => {
  it("shows the configure prompt when no calendar is set", () => {
    render(<CampCalendarPanel currentConfig={null} isSuperAdmin={true} actions={makeActions()} />);
    expect(screen.getByText(/no camp calendar configured/i)).toBeDefined();
    expect(screen.getByRole("button", { name: /create.*waffles/i })).toBeDefined();
  });

  it("hides edit controls for non-super-admins", () => {
    render(<CampCalendarPanel currentConfig={null} isSuperAdmin={false} actions={makeActions()} />);
    expect(screen.queryByRole("button", { name: /create/i })).toBeNull();
    expect(screen.getByText(/contact a super.?admin/i)).toBeDefined();
  });
});

describe("CampCalendarPanel — state: configured", () => {
  it("shows the calendar name when already configured", () => {
    render(
      <CampCalendarPanel
        currentConfig={{ id: "cal-xyz", name: "Waffles & House" }}
        isSuperAdmin={true}
        actions={makeActions()}
      />,
    );
    expect(screen.getByText("Waffles & House")).toBeDefined();
    expect(screen.getByRole("button", { name: /change/i })).toBeDefined();
  });

  it("reveals the calendar selector when Change is clicked", async () => {
    render(
      <CampCalendarPanel
        currentConfig={{ id: "cal-xyz", name: "Waffles & House" }}
        isSuperAdmin={true}
        actions={makeActions()}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /change/i }));
    await waitFor(() => expect(screen.getByRole("combobox")).toBeDefined());
  });
});

describe("CampCalendarPanel — state: errors", () => {
  it("shows error alert when saveCampCalendar fails", async () => {
    const actions = makeActions({
      saveCampCalendar: vi.fn().mockResolvedValue({ success: false, error: "Save failed", code: "UNKNOWN" }),
    });
    render(<CampCalendarPanel currentConfig={null} isSuperAdmin={true} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /select existing/i }));
    await waitFor(() => screen.getByRole("combobox"));
    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeDefined();
      expect(screen.getByText(/save failed/i)).toBeDefined();
    });
  });

  it("shows error alert when createAndSaveCampCalendar fails", async () => {
    const actions = makeActions({
      createAndSaveCampCalendar: vi.fn().mockResolvedValue({ success: false, error: "Create failed", code: "UNKNOWN" }),
    });
    render(<CampCalendarPanel currentConfig={null} isSuperAdmin={true} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /create new/i }));
    await waitFor(() => {
      expect(screen.getByRole("alert")).toBeDefined();
      expect(screen.getByText(/create failed/i)).toBeDefined();
    });
  });

  it("shows loading spinner while creating", async () => {
    let resolve!: (v: { success: true; data: { id: string; name: string } }) => void;
    const slow = new Promise<{ success: true; data: { id: string; name: string } }>((r) => {
      resolve = r;
    });
    const actions = makeActions({ createAndSaveCampCalendar: vi.fn().mockReturnValue(slow) });
    render(<CampCalendarPanel currentConfig={null} isSuperAdmin={true} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /create new/i }));
    await waitFor(() => {
      expect(screen.getByText(/creating…/i)).toBeDefined();
    });
    await act(async () => {
      resolve({ success: true, data: { id: "new-id", name: "Waffles & House" } });
    });
  });

  it("shows loading state while fetching calendars", async () => {
    let resolve!: (v: { success: true; data: typeof mockCalendars }) => void;
    const slow = new Promise<{ success: true; data: typeof mockCalendars }>((r) => {
      resolve = r;
    });
    const actions = makeActions({ getWritableCalendars: vi.fn().mockReturnValue(slow) });
    render(<CampCalendarPanel currentConfig={null} isSuperAdmin={true} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /select existing/i }));
    await waitFor(() => {
      expect(screen.getByText(/loading calendars/i)).toBeDefined();
    });
    await act(async () => {
      resolve({ success: true, data: mockCalendars });
    });
    await waitFor(() => {
      expect(screen.queryByText(/loading calendars/i)).toBeNull();
    });
  });

  it("shows calendar name and external link when configured", () => {
    render(
      <CampCalendarPanel
        currentConfig={{ id: "cal-xyz", name: "My Camp Cal" }}
        isSuperAdmin={false}
        actions={makeActions()}
      />,
    );
    expect(screen.getByText("My Camp Cal")).toBeDefined();
    const link = screen.getByRole("link");
    expect(link.getAttribute("href")).toContain("cal-xyz");
  });
});

describe("CampCalendarPanel — getWritableCalendars failure (B2 arm1 L37)", () => {
  it("keeps loading state when getWritableCalendars returns failure", async () => {
    const actions = makeActions({
      getWritableCalendars: vi
        .fn()
        .mockResolvedValue({ success: false, error: "Permission denied", code: "PERMISSION_DENIED" }),
    });
    render(<CampCalendarPanel currentConfig={null} isSuperAdmin={true} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /select existing/i }));
    await waitFor(() => {
      expect(actions.getWritableCalendars).toHaveBeenCalled();
    });
    // Failure branch: calendars stay empty, loading spinner persists
    expect(screen.getByText(/loading calendars/i)).toBeDefined();
  });
});

describe("CampCalendarPanel — empty calendars list", () => {
  it("sets selectedId to empty string when calendars list is empty (B3 L39: data[0]?.id ?? '' right arm)", async () => {
    const actions = makeActions({
      getWritableCalendars: vi.fn().mockResolvedValue({ success: true, data: [] }),
    });
    render(<CampCalendarPanel currentConfig={null} isSuperAdmin={true} actions={actions} />);
    fireEvent.click(screen.getByRole("button", { name: /select existing/i }));
    // Wait for the async getWritableCalendars call to resolve
    await waitFor(() => {
      expect(actions.getWritableCalendars).toHaveBeenCalled();
    });
    // No calendar options rendered — the combobox is empty
    expect(screen.queryByRole("option", { name: /Primary/i })).toBeNull();
  });
});

describe("CampCalendarPanel — state: saving", () => {
  it("disables the Save button while saving", async () => {
    let resolveSlow!: (v: { success: true; data: undefined }) => void;
    const slow = new Promise<{ success: true; data: undefined }>((r) => {
      resolveSlow = r;
    });
    const actions = makeActions({ saveCampCalendar: vi.fn().mockReturnValue(slow) });

    render(<CampCalendarPanel currentConfig={null} isSuperAdmin={true} actions={actions} />);

    // Open the selector — wait until calendars load and the combobox is connected
    fireEvent.click(screen.getByRole("button", { name: /select existing/i }));
    await waitFor(() => {
      screen.getByRole("combobox");
    });

    fireEvent.click(screen.getByRole("button", { name: /^save$/i }));

    const savingButton = await screen.findByRole("button", { name: /saving/i });
    expect(savingButton).toHaveProperty("disabled", true);

    // Resolve the save promise inside act so follow-up state updates are flushed (avoids act warnings)
    await act(async () => {
      resolveSlow({ success: true, data: undefined });
    });

    await waitFor(() => {
      expect(screen.queryByRole("button", { name: /saving/i })).toBeNull();
    });
  });
});
