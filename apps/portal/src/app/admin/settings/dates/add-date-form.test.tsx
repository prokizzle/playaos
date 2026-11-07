// @vitest-environment jsdom
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { AddDateForm } from "./add-date-form";

function fill(title: string, date: string) {
  fireEvent.change(screen.getByLabelText("Title"), { target: { value: title } });
  fireEvent.change(screen.getByLabelText("Start Date"), { target: { value: date } });
}

const titleValue = () => (screen.getByLabelText("Title") as HTMLInputElement).value;

afterEach(() => {
  vi.clearAllMocks();
});

describe("AddDateForm", () => {
  it("shows a refused create's message and keeps the draft", async () => {
    const create = vi.fn().mockResolvedValue({ success: false, error: "Dates must fall in 2026" });
    render(<AddDateForm create={create} />);
    fill("Gate opens", "2027-08-23");

    fireEvent.submit(screen.getByLabelText("Title").closest("form") as HTMLFormElement);

    expect(await screen.findByRole("alert")).toHaveProperty("textContent", "Dates must fall in 2026");
    expect(titleValue()).toBe("Gate opens");
    const sent = create.mock.calls[0]?.[0] as FormData;
    expect(sent.get("title")).toBe("Gate opens");
    expect(sent.get("date")).toBe("2027-08-23");
  });

  it("clears the inputs and any earlier error after a successful create", async () => {
    const create = vi
      .fn()
      .mockResolvedValueOnce({ success: false, error: "Event is archived" })
      .mockResolvedValueOnce({ success: true });
    render(<AddDateForm create={create} />);
    fill("Gate opens", "2026-08-23");
    const form = screen.getByLabelText("Title").closest("form") as HTMLFormElement;

    fireEvent.submit(form);
    await screen.findByRole("alert");
    fireEvent.submit(form);

    await waitFor(() => expect(titleValue()).toBe(""));
    expect(screen.queryByRole("alert")).toBeNull();
    expect(create).toHaveBeenCalledTimes(2);
  });
});
