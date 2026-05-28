import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { CustomDomainForm } from "./custom-domain-form";

describe("CustomDomainForm", () => {
  it("submits customDomain + authCustomDomain via the injected action", async () => {
    const saveCustomDomain = vi.fn().mockResolvedValue({ success: true });
    render(
      <CustomDomainForm
        initialValues={{ customDomain: "foo.example", authCustomDomain: null }}
        actions={{ saveCustomDomain }}
      />,
    );
    fireEvent.change(screen.getByRole("textbox", { name: /^custom domain/i }), {
      target: { value: "bar.example" },
    });
    fireEvent.change(screen.getByRole("textbox", { name: /auth custom domain/i }), {
      target: { value: "auth.bar.example" },
    });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() =>
      expect(saveCustomDomain).toHaveBeenCalledWith({
        customDomain: "bar.example",
        authCustomDomain: "auth.bar.example",
      }),
    );
  });
});
