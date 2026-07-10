// @vitest-environment jsdom
import type { ReactNode } from "react";

import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mockRefresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: mockRefresh }) }));
vi.mock("lucide-react", () => ({ RefreshCw: () => null }));
vi.mock("@playaos/ui-kit", () => ({
  Button: ({ children, onClick, disabled }: { children?: ReactNode; onClick?: () => void; disabled?: boolean }) => (
    <button type="button" onClick={onClick} disabled={disabled}>
      {children}
    </button>
  ),
}));

import { RefreshFromGivebutterButton } from "./refresh-from-givebutter-button";

describe("RefreshFromGivebutterButton", () => {
  it("shows the reconcile counts on success", async () => {
    const action = vi
      .fn()
      .mockResolvedValue({ success: true, data: { matched: 3, created: 1, orphansInGivebutter: 2 } });
    render(<RefreshFromGivebutterButton action={action} />);

    fireEvent.click(screen.getByText("Refresh from Givebutter"));

    expect(await screen.findByText(/3 matched/)).toBeTruthy();
    expect(screen.getByText(/1 re-created/)).toBeTruthy();
    expect(screen.getByText(/2 Givebutter-only/)).toBeTruthy();
    expect(action).toHaveBeenCalledTimes(1);
  });

  it("surfaces the user-safe error string on failure", async () => {
    const action = vi
      .fn()
      .mockResolvedValue({ success: false, error: "Check the Givebutter integration", code: "VALIDATION" });
    render(<RefreshFromGivebutterButton action={action} />);

    fireEvent.click(screen.getByText("Refresh from Givebutter"));

    expect(await screen.findByText("Check the Givebutter integration")).toBeTruthy();
  });
});
