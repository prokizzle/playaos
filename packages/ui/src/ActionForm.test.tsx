import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { ActionForm } from "./ActionForm";

const noop = vi.fn().mockResolvedValue({ ok: true } as const);

const failingAction = vi.fn().mockRejectedValue(new Error("DB error"));
const _failResultAction = vi.fn().mockResolvedValue({ ok: false, error: "Failed" });

const basicFields = [{ name: "subject", type: "text" as const, label: "Subject" }];

const allFields = [
  { name: "title", type: "text" as const, label: "Title" },
  { name: "body", type: "textarea" as const, label: "Body", rows: 8 },
  { name: "role", type: "select" as const, label: "Role", options: [{ value: "admin", label: "Admin" }] },
  { name: "agree", type: "checkbox" as const, label: "I agree" },
];

describe("ActionForm", () => {
  it("renders text input from field schema", () => {
    render(<ActionForm action={noop} fields={basicFields} submitLabel="Send" />);
    expect(screen.getByLabelText("Subject")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Send" })).toBeInTheDocument();
  });

  it("renders all field types", () => {
    render(<ActionForm action={noop} fields={allFields} />);
    expect(screen.getByLabelText("Title")).toBeInTheDocument();
    expect(screen.getByLabelText("Body")).toBeInTheDocument();
    expect(screen.getByLabelText("Role")).toBeInTheDocument();
    expect(screen.getByLabelText("I agree")).toBeInTheDocument();
  });

  it("defaults submit label to Submit", () => {
    render(<ActionForm action={noop} fields={basicFields} />);
    expect(screen.getByRole("button", { name: "Submit" })).toBeInTheDocument();
  });

  it("calls onError when action throws", async () => {
    const onError = vi.fn();
    render(<ActionForm action={failingAction} fields={basicFields} onError={onError} />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(onError).toHaveBeenCalledWith("DB error"));
  });

  it("calls onSuccess when action resolves", async () => {
    const onSuccess = vi.fn();
    render(<ActionForm action={noop} fields={basicFields} onSuccess={onSuccess} />);
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(onSuccess).toHaveBeenCalled());
  });

  it("renders children slot", () => {
    render(
      <ActionForm action={noop} fields={basicFields}>
        <p data-testid="extra">Custom content</p>
      </ActionForm>,
    );
    expect(screen.getByTestId("extra")).toBeInTheDocument();
  });

  it("shows global error when action fails", async () => {
    render(<ActionForm action={failingAction} fields={basicFields} />);
    fireEvent.click(screen.getByRole("button"));
    expect(await screen.findByRole("alert")).toHaveTextContent("DB error");
  });
});
