import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { BrandingForm } from "./branding-form";

describe("BrandingForm", () => {
  const initialValues = {
    authPrimaryColor: "#ff0000",
    authLegalCopy: null,
    authShowPoweredBy: true,
  };

  const imageFields = {
    logo: { currentUrl: "https://x/logo.png", uploadAction: vi.fn(), removeAction: vi.fn() },
    hero: { currentUrl: null, uploadAction: vi.fn(), removeAction: vi.fn() },
    authLogo: { currentUrl: null, uploadAction: vi.fn(), removeAction: vi.fn() },
  };

  it("submits the auth branding fields via the injected action", async () => {
    const updateBranding = vi.fn().mockResolvedValue({ success: true });
    render(<BrandingForm initialValues={initialValues} imageFields={imageFields} actions={{ updateBranding }} />);

    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() =>
      expect(updateBranding).toHaveBeenCalledWith(
        expect.objectContaining({
          authPrimaryColor: "#ff0000",
          authShowPoweredBy: true,
        }),
      ),
    );
  });

  it("toggles authShowPoweredBy", async () => {
    const updateBranding = vi.fn().mockResolvedValue({ success: true });
    render(<BrandingForm initialValues={initialValues} imageFields={imageFields} actions={{ updateBranding }} />);
    fireEvent.click(screen.getByRole("checkbox", { name: /powered by/i }));
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() =>
      expect(updateBranding).toHaveBeenCalledWith(expect.objectContaining({ authShowPoweredBy: false })),
    );
  });

  it("renders an upload field per branding image", () => {
    const updateBranding = vi.fn().mockResolvedValue({ success: true });
    render(<BrandingForm initialValues={initialValues} imageFields={imageFields} actions={{ updateBranding }} />);
    expect(screen.getByLabelText(/^logo file/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/hero image file/i)).toBeInTheDocument();
    expect(screen.getByLabelText(/auth logo file/i)).toBeInTheDocument();
  });
});
