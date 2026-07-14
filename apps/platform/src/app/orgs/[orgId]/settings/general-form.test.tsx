import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }) }));

import { GeneralForm } from "./general-form";

describe("GeneralForm", () => {
  const initialValues = {
    name: "Camp Foo",
    slug: "camp-foo",
    description: "desc",
    tagline: "tag",
    contactEmail: null,
  };

  it("renders the slug read-only (not an editable input)", () => {
    render(<GeneralForm initialValues={initialValues} actions={{ updateGeneral: vi.fn() }} />);
    expect(screen.getByText("camp-foo")).toBeInTheDocument();
    expect(screen.queryByRole("textbox", { name: /slug/i })).not.toBeInTheDocument();
  });

  it("submits name/description/tagline via the injected action", async () => {
    const updateGeneral = vi.fn().mockResolvedValue({ success: true });
    render(<GeneralForm initialValues={initialValues} actions={{ updateGeneral }} />);

    fireEvent.change(screen.getByRole("textbox", { name: /name/i }), { target: { value: "Camp Bar" } });
    fireEvent.click(screen.getByRole("button", { name: /save/i }));

    await waitFor(() =>
      expect(updateGeneral).toHaveBeenCalledWith({
        name: "Camp Bar",
        description: "desc",
        tagline: "tag",
        contactEmail: null,
        emailFromName: "PlayaOS",
      }),
    );
  });

  it("submits the contactEmail", async () => {
    const updateGeneral = vi.fn().mockResolvedValue({ success: true });
    render(
      <GeneralForm
        initialValues={{
          name: "Camp X",
          slug: "camp-x",
          description: null,
          tagline: null,
          contactEmail: "old@camp.org",
          emailFromName: "PlayaOS",
        }}
        actions={{ updateGeneral }}
      />,
    );
    const input = screen.getByLabelText("Contact Email");
    fireEvent.change(input, { target: { value: "new@camp.org" } });
    fireEvent.click(screen.getByRole("button", { name: /save changes/i }));
    await waitFor(() =>
      expect(updateGeneral).toHaveBeenCalledWith(expect.objectContaining({ contactEmail: "new@camp.org" })),
    );
  });

  it("shows the error returned by the action", async () => {
    const updateGeneral = vi.fn().mockResolvedValue({ success: false, error: "nope" });
    render(<GeneralForm initialValues={initialValues} actions={{ updateGeneral }} />);
    fireEvent.click(screen.getByRole("button", { name: /save/i }));
    await waitFor(() => expect(screen.getByText("nope")).toBeInTheDocument());
  });
});
