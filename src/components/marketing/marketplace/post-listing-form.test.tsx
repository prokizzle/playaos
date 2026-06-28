import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PostListingForm } from "./post-listing-form";

describe("PostListingForm", () => {
  it("collects the fields and calls onSubmit", async () => {
    const onSubmit = vi.fn().mockResolvedValue(undefined);
    render(<PostListingForm defaultReplyEmail="me@example.com" onSubmit={onSubmit} />);

    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "Bike" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "A good bike" } });
    fireEvent.change(screen.getByLabelText(/Price/), { target: { value: "50" } });
    fireEvent.click(screen.getByRole("button", { name: /post listing/i }));

    await waitFor(() => expect(onSubmit).toHaveBeenCalledTimes(1));
    expect(onSubmit.mock.calls[0][0]).toMatchObject({
      category: "for_sale",
      title: "Bike",
      body: "A good bike",
      price: 50,
      replyEmail: "me@example.com",
    });
  });

  it("prefills the reply email", () => {
    render(<PostListingForm defaultReplyEmail="me@example.com" onSubmit={vi.fn()} />);
    expect(screen.getByLabelText("Reply email")).toHaveValue("me@example.com");
  });

  it("surfaces a submit error and re-enables the button", async () => {
    const onSubmit = vi.fn().mockRejectedValue(new Error("Listing limit reached"));
    render(<PostListingForm onSubmit={onSubmit} />);
    fireEvent.change(screen.getByLabelText("Title"), { target: { value: "x" } });
    fireEvent.change(screen.getByLabelText("Description"), { target: { value: "y" } });
    fireEvent.change(screen.getByLabelText("Reply email"), { target: { value: "a@b.com" } });
    fireEvent.click(screen.getByRole("button", { name: /post listing/i }));

    await waitFor(() => expect(screen.getByText("Listing limit reached")).toBeInTheDocument());
    expect(screen.getByRole("button", { name: /post listing/i })).not.toBeDisabled();
  });
});
