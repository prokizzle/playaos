import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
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

it("preserves server field errors and clears them after a successful retry", async () => {
  const action = vi
    .fn()
    .mockResolvedValueOnce({ ok: false, error: "Check your input", fieldErrors: { subject: "Subject is too short" } })
    .mockResolvedValue({ ok: true });
  render(<ActionForm action={action} fields={basicFields} />);
  fireEvent.click(screen.getByRole("button"));
  expect(await screen.findByText("Subject is too short")).toBeVisible();
  expect(screen.getByRole("alert")).toHaveTextContent("Check your input");
  fireEvent.click(screen.getByRole("button"));
  await waitFor(() => expect(screen.queryByText("Subject is too short")).toBeNull());
  expect(screen.queryByRole("alert")).toBeNull();
});

it.each(["structured", "thrown"])(
  "retains all controlled drafts on a %s failure and resets only after success",
  async (failure) => {
    const action = vi
      .fn()
      .mockImplementationOnce(async () => {
        if (failure === "thrown") throw new Error("Unavailable");
        return { ok: false, error: "Unavailable" };
      })
      .mockResolvedValue({ ok: true });
    render(
      <ActionForm
        action={action}
        fields={[
          { name: "text", type: "text", label: "Text" },
          { name: "body", type: "textarea", label: "Body" },
          {
            name: "choice",
            type: "select",
            label: "Choice",
            options: [
              { value: "first", label: "First" },
              { value: "second", label: "Second" },
            ],
          },
          { name: "agree", type: "checkbox", label: "Agree" },
        ]}
      />,
    );
    expect(screen.getByLabelText("Choice")).toHaveValue("first");
    fireEvent.change(screen.getByLabelText("Text"), { target: { value: "Draft text" } });
    fireEvent.change(screen.getByLabelText("Body"), { target: { value: "Draft body" } });
    fireEvent.change(screen.getByLabelText("Choice"), { target: { value: "second" } });
    fireEvent.click(screen.getByLabelText("Agree"));
    fireEvent.click(screen.getByRole("button"));
    expect(await screen.findByRole("alert")).toHaveTextContent("Unavailable");
    expect(screen.getByLabelText("Text")).toHaveValue("Draft text");
    expect(screen.getByLabelText("Body")).toHaveValue("Draft body");
    expect(screen.getByLabelText("Choice")).toHaveValue("second");
    expect(screen.getByLabelText("Agree")).toBeChecked();
    fireEvent.click(screen.getByRole("button"));
    await waitFor(() => expect(screen.getByLabelText("Text")).toHaveValue(""));
    expect(screen.getByLabelText("Body")).toHaveValue("");
    expect(screen.getByLabelText("Choice")).toHaveValue("first");
    expect(screen.getByLabelText("Agree")).not.toBeChecked();
  },
);

it("disables schema fields and child controls while the action is pending", async () => {
  let resolve: (value: { ok: true }) => void = () => undefined;
  const action = () =>
    new Promise<{ ok: true }>((done) => {
      resolve = done;
    });
  render(
    <ActionForm action={action} fields={basicFields}>
      <input aria-label="Child control" />
    </ActionForm>,
  );
  fireEvent.click(screen.getByRole("button"));
  expect(screen.getByLabelText("Subject")).toBeDisabled();
  expect(screen.getByLabelText("Child control")).toBeDisabled();
  await act(async () => resolve({ ok: true }));
  expect(screen.getByLabelText("Subject")).toBeEnabled();
});
