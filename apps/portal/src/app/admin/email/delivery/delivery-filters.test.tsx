// @vitest-environment jsdom
import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const push = vi.fn();
let currentParams = new URLSearchParams("status=failed");
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
  usePathname: () => "/admin/email/delivery",
  useSearchParams: () => currentParams,
}));

import { DeliveryFilters } from "./delivery-filters";

describe("DeliveryFilters", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    push.mockClear();
    currentParams = new URLSearchParams("status=failed");
  });
  afterEach(() => {
    vi.clearAllTimers();
    vi.useRealTimers();
  });

  it("pushes a date filter immediately, preserving the active status", () => {
    render(<DeliveryFilters />);
    fireEvent.change(screen.getByLabelText("Filter from date"), { target: { value: "2026-06-01" } });
    expect(push).toHaveBeenCalledWith("/admin/email/delivery?status=failed&from=2026-06-01");
  });

  it("debounces the recipient search before pushing", () => {
    currentParams = new URLSearchParams("status=pending");
    render(<DeliveryFilters />);
    fireEvent.change(screen.getByLabelText("Search by recipient"), { target: { value: "ada@example.com" } });
    expect(push).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(push).toHaveBeenCalledWith("/admin/email/delivery?status=pending&q=ada%40example.com");
  });

  it("reflects the URL's q value in the search box (synced from searchParams)", () => {
    currentParams = new URLSearchParams("status=failed&q=existing@x.com");
    render(<DeliveryFilters />);
    expect(screen.getByLabelText("Search by recipient")).toHaveValue("existing@x.com");
  });
});
