import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { BrandingForm } from "./branding-form";

describe("BrandingForm", () => {
  const initialValues = {
    logoUrl: "https://x/logo.png",
    heroUrl: null,
    authLogoUrl: null,
    authPrimaryColor: "#ff0000",
    authLegalCopy: null,
    authShowPoweredBy: true,
  };

  it("submits all branding fields via the injected action", async () => {
    const updateBranding = vi.fn().mockResolvedValue({ success: true });
    render(<BrandingForm initialValues={initialValues} actions={{ updateBranding }} />);

    fireEvent.change(screen.getByRole("textbox", { name: /hero image url/i }), {
      target: { value: "https://x/hero.jpg" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() =>
      expect(updateBranding).toHaveBeenCalledWith(
        expect.objectContaining({
          logoUrl: "https://x/logo.png",
          heroUrl: "https://x/hero.jpg",
          authPrimaryColor: "#ff0000",
        }),
      ),
    );
  });

  it("toggles authShowPoweredBy", async () => {
    const updateBranding = vi.fn().mockResolvedValue({ success: true });
    render(<BrandingForm initialValues={initialValues} actions={{ updateBranding }} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /powered by/i }));
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() =>
      expect(updateBranding).toHaveBeenCalledWith(expect.objectContaining({ authShowPoweredBy: false })),
    );
  });
});
