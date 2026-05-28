import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { SignInToggles } from "./sign-in-toggles";

describe("SignInToggles", () => {
  const initial = { googleEnabled: false, appleEnabled: false, passkeysEnabled: false };

  it("saves the updated google toggle via the injected action", async () => {
    const saveSignInOptions = vi.fn().mockResolvedValue({ success: true });
    render(<SignInToggles initialValues={initial} actions={{ saveSignInOptions }} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /google/i }));
    await waitFor(() =>
      expect(saveSignInOptions).toHaveBeenCalledWith(
        expect.objectContaining({ googleEnabled: true, appleEnabled: false, passkeysEnabled: false }),
      ),
    );
  });

  it("surfaces an action error", async () => {
    const saveSignInOptions = vi.fn().mockResolvedValue({ success: false, error: "boom" });
    render(<SignInToggles initialValues={initial} actions={{ saveSignInOptions }} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /apple/i }));
    await waitFor(() => expect(screen.getByText("boom")).toBeInTheDocument());
  });
});
