import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const refresh = vi.fn();
vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh }) }));

import { BrandingImageField } from "./branding-image-field";

describe("BrandingImageField", () => {
  it("renders a preview image when currentUrl is set", () => {
    render(
      <BrandingImageField label="Logo" currentUrl="https://x/logo.png" uploadAction={vi.fn()} removeAction={vi.fn()} />,
    );
    const img = screen.getByRole("img", { name: /logo/i });
    expect(img).toHaveAttribute("src", "https://x/logo.png");
  });

  it("renders a placeholder when currentUrl is null", () => {
    render(<BrandingImageField label="Logo" currentUrl={null} uploadAction={vi.fn()} removeAction={vi.fn()} />);
    expect(screen.getByText(/no image/i)).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /remove/i })).not.toBeInTheDocument();
  });

  it("calls uploadAction with a FormData containing the selected file", async () => {
    const uploadAction = vi.fn().mockResolvedValue({ success: true });
    render(<BrandingImageField label="Logo" currentUrl={null} uploadAction={uploadAction} removeAction={vi.fn()} />);

    const file = new File([new Uint8Array([1, 2, 3])], "logo.png", { type: "image/png" });
    const input = screen.getByLabelText(/logo file/i);
    fireEvent.change(input, { target: { files: [file] } });

    await waitFor(() => expect(uploadAction).toHaveBeenCalledTimes(1));
    const fd = uploadAction.mock.calls[0][0] as FormData;
    expect(fd.get("file")).toBe(file);
    await waitFor(() => expect(refresh).toHaveBeenCalled());
  });

  it("calls removeAction when Remove is clicked", async () => {
    const removeAction = vi.fn().mockResolvedValue({ success: true });
    render(
      <BrandingImageField
        label="Logo"
        currentUrl="https://x/logo.png"
        uploadAction={vi.fn()}
        removeAction={removeAction}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /remove/i }));
    await waitFor(() => expect(removeAction).toHaveBeenCalledTimes(1));
  });

  it("shows an error alert when upload fails", async () => {
    const uploadAction = vi.fn().mockResolvedValue({ success: false, error: "Too big" });
    render(<BrandingImageField label="Logo" currentUrl={null} uploadAction={uploadAction} removeAction={vi.fn()} />);
    const file = new File([new Uint8Array([1])], "logo.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText(/logo file/i), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText("Too big")).toBeInTheDocument());
  });

  it("shows an error alert when the upload action throws", async () => {
    const uploadAction = vi.fn().mockRejectedValue(new Error("Network down"));
    render(<BrandingImageField label="Logo" currentUrl={null} uploadAction={uploadAction} removeAction={vi.fn()} />);
    const file = new File([new Uint8Array([1])], "logo.png", { type: "image/png" });
    fireEvent.change(screen.getByLabelText(/logo file/i), { target: { files: [file] } });
    await waitFor(() => expect(screen.getByText("Network down")).toBeInTheDocument());
  });

  it("shows an error alert when the remove action throws", async () => {
    const removeAction = vi.fn().mockRejectedValue(new Error("Remove exploded"));
    render(
      <BrandingImageField
        label="Logo"
        currentUrl="https://x/logo.png"
        uploadAction={vi.fn()}
        removeAction={removeAction}
      />,
    );
    fireEvent.click(screen.getByRole("button", { name: /remove/i }));
    await waitFor(() => expect(screen.getByText("Remove exploded")).toBeInTheDocument());
  });
});
