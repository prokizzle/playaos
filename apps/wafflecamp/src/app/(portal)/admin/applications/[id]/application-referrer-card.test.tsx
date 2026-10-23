import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh }),
}));

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

import { ApplicationReferrerCard } from "./application-referrer-card";

describe("ApplicationReferrerCard", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("searches and auto-saves on selection", async () => {
    const searchReferrers = vi.fn().mockResolvedValue([{ id: "m1", displayName: "Morgan" }]);
    const updateReferrer = vi.fn().mockResolvedValue({ success: true, data: undefined });

    render(
      <ApplicationReferrerCard
        applicationId="app-1"
        applicantUserId="applicant-1"
        initialReferrer={null}
        actions={{ searchReferrers, updateReferrer }}
      />,
    );

    fireEvent.change(screen.getByLabelText("Search members to set as referrer"), {
      target: { value: "mor" },
    });
    await act(() => vi.advanceTimersByTimeAsync(300));

    expect(searchReferrers).toHaveBeenCalledWith("mor", "applicant-1");
    fireEvent.click(await screen.findByRole("button", { name: "Morgan" }));

    await waitFor(() => expect(updateReferrer).toHaveBeenCalledWith("app-1", "m1"));
    expect(refresh).toHaveBeenCalled();
    expect(screen.getByText("Morgan")).toBeTruthy();
  });

  it("clears an existing referrer", async () => {
    const updateReferrer = vi.fn().mockResolvedValue({ success: true, data: undefined });

    render(
      <ApplicationReferrerCard
        applicationId="app-1"
        applicantUserId="applicant-1"
        initialReferrer={{ id: "m1", displayName: "Morgan" }}
        actions={{
          searchReferrers: vi.fn(),
          updateReferrer,
        }}
      />,
    );

    fireEvent.click(screen.getByLabelText("Clear referrer Morgan"));

    await waitFor(() => expect(updateReferrer).toHaveBeenCalledWith("app-1", null));
  });

  it("rolls back selection when save fails", async () => {
    const searchReferrers = vi.fn().mockResolvedValue([{ id: "m1", displayName: "Morgan" }]);
    const updateReferrer = vi.fn().mockResolvedValue({ success: false, error: "Nope" });

    render(
      <ApplicationReferrerCard
        applicationId="app-1"
        applicantUserId="applicant-1"
        initialReferrer={null}
        actions={{ searchReferrers, updateReferrer }}
      />,
    );

    fireEvent.change(screen.getByLabelText("Search members to set as referrer"), {
      target: { value: "mor" },
    });
    await act(() => vi.advanceTimersByTimeAsync(300));
    fireEvent.click(await screen.findByRole("button", { name: "Morgan" }));

    await waitFor(() => expect(screen.getByRole("alert")).toHaveTextContent("Nope"));
    expect(screen.getByLabelText("Search members to set as referrer")).toBeTruthy();
  });
});
