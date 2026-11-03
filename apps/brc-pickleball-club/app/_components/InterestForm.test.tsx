// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { InterestForm } from "./InterestForm";
const m = vi.hoisted(() => ({ submit: vi.fn(), capture: vi.fn(), ga: vi.fn() }));
vi.mock("../actions", () => ({ submitInterest: m.submit }));
vi.mock("posthog-js/react", () => ({ usePostHog: () => ({ capture: m.capture }) }));
vi.mock("@next/third-parties/google", () => ({ sendGAEvent: m.ga }));
const key = "22222222-2222-4222-8222-222222222222";
beforeEach(() => {
  sessionStorage.clear();
  sessionStorage.setItem("brc-interest-submission", key);
  m.submit.mockReset();
  m.capture.mockReset();
  m.ga.mockReset();
  m.submit.mockResolvedValue({ status: "error", message: "Could not confirm saved answers." });
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  sessionStorage.clear();
});
function submitForm() {
  const form = screen.getByRole("button", { name: "Submit application" }).closest("form");
  if (!form) throw new Error("Form missing");
  fireEvent.submit(form);
}
it("retains controlled draft and receipt key after a fulfilled validation/ambiguous error", async () => {
  const { container } = render(<InterestForm />);
  await waitFor(() => expect((container.querySelector('[name="submissionId"]') as HTMLInputElement).value).toBe(key));
  fireEvent.change(screen.getByLabelText(/Your name/), { target: { value: "Original Name" } });
  fireEvent.change(screen.getByLabelText(/^Email/), { target: { value: "person@example.test" } });
  fireEvent.change(screen.getByLabelText(/Home city/), { target: { value: "Original City" } });
  fireEvent.change(screen.getByLabelText(/Burns under/), { target: { value: "0" } });
  fireEvent.change(screen.getByLabelText(/Pickleball level/), { target: { value: "beginner" } });
  fireEvent.change(screen.getByLabelText(/Housing plan/), { target: { value: "tent" } });
  expect((screen.getByLabelText(/Housing plan/) as HTMLSelectElement).value).toBe("tent");
  const consent = screen.getByLabelText(/I agree to follow Burning Man/) as HTMLInputElement;
  expect(consent.checked).toBe(false);
  fireEvent.click(consent);
  submitForm();
  await waitFor(() => expect(m.submit).toHaveBeenCalledOnce());
  await screen.findByRole("alert");
  expect((screen.getByLabelText(/Your name/) as HTMLInputElement).value).toBe("Original Name");
  expect((screen.getByLabelText(/Home city/) as HTMLInputElement).value).toBe("Original City");
  expect((screen.getByLabelText(/Housing plan/) as HTMLSelectElement).value).toBe("tent");
  expect(consent.checked).toBe(true);
  expect((screen.getByLabelText(/Burns under/) as HTMLSelectElement).value).toBe("0");
  expect((screen.getByLabelText(/Pickleball level/) as HTMLSelectElement).value).toBe("beginner");
  submitForm();
  await waitFor(() => expect(m.submit).toHaveBeenCalledTimes(2));
  expect(m.submit.mock.calls.map((call) => (call[1] as FormData).get("submissionId"))).toEqual([key, key]);
  expect(m.submit.mock.calls.map((call) => (call[1] as FormData).get("housing"))).toEqual(["tent", "tent"]);
  expect(m.submit.mock.calls.map((call) => (call[1] as FormData).get("principlesConsent"))).toEqual(["yes", "yes"]);
  expect(sessionStorage.length).toBe(1);
  expect(sessionStorage.getItem("brc-interest-submission")).toBe(key);
});
it("uses the same opaque key after unmount/reload without persisting personal answers", async () => {
  const first = render(<InterestForm />);
  await waitFor(() => expect(first.container.querySelector('[name="submissionId"]')?.getAttribute("value")).toBe(key));
  first.unmount();
  const second = render(<InterestForm />);
  await waitFor(() => expect(second.container.querySelector('[name="submissionId"]')?.getAttribute("value")).toBe(key));
  expect((screen.getByLabelText(/Your name/) as HTMLInputElement).value).toBe("");
  expect(
    [...Array(sessionStorage.length)].map((_, index) => sessionStorage.getItem(sessionStorage.key(index) ?? "")),
  ).toEqual([key]);
});
it("keeps the accepted receipt key and emits no applicant email or city analytics", async () => {
  m.submit.mockResolvedValue({
    status: "success",
    message: "Application saved.",
    applicationId: "11111111-1111-4111-8111-111111111111",
    year: 2031,
    replayed: false,
  });
  render(<InterestForm />);
  submitForm();
  await screen.findByText("Application saved.");
  expect(screen.getByText("Saved for camp year 2031.")).toBeTruthy();
  expect(sessionStorage.getItem("brc-interest-submission")).toBe(key);
  // Analytics fires from a passive effect, which React may flush after the success UI is visible.
  await waitFor(() => expect(m.ga).toHaveBeenCalledExactlyOnceWith("event", "manual_event_SUBMIT_LEAD_FORM"));
  expect(m.capture).toHaveBeenCalledWith("interest_form_receipt", {
    application_id: "11111111-1111-4111-8111-111111111111",
    year: 2031,
  });
});
it("fails closed if an opaque key cannot be retained for a later retry", async () => {
  vi.spyOn(Storage.prototype, "getItem").mockImplementation(() => {
    throw new Error("Storage blocked");
  });
  render(<InterestForm />);
  expect((await screen.findByRole("alert")).textContent).toContain("could not retain a submission ID");
  const button = screen.getByRole("button", { name: "Submit application" });
  expect(button.matches(":disabled")).toBe(true);
  fireEvent.click(button);
  expect(m.submit).not.toHaveBeenCalled();
});

it("keeps a honeypot acknowledgement neutral without claiming a saved application", async () => {
  m.submit.mockResolvedValue({ status: "success", message: "Thanks — we'll be in touch." });
  render(<InterestForm />);
  submitForm();
  await screen.findByText("Thanks for your interest.");
  expect(screen.queryByText("You’re in the pile.")).toBeNull();
  expect(m.capture).not.toHaveBeenCalled();
  expect(m.ga).not.toHaveBeenCalled();
});

it("shows an owned replay's original camp year rather than implying the current season", async () => {
  m.submit.mockResolvedValue({
    status: "success",
    message: "Your previously saved application has been confirmed. There is no need to submit it again.",
    applicationId: "11111111-1111-4111-8111-111111111111",
    year: 2024,
    replayed: true,
  });
  render(<InterestForm />);
  submitForm();
  await screen.findByText("Saved for camp year 2024.");
  expect(screen.queryByText("Saved for camp year 2031.")).toBeNull();
});
it("does not invent a saved camp year when an older response omits it", async () => {
  m.submit.mockResolvedValue({
    status: "success",
    message: "Application saved.",
    applicationId: "11111111-1111-4111-8111-111111111111",
  });
  render(<InterestForm />);
  submitForm();
  await screen.findByText("Application saved.");
  expect(screen.queryByText(/Saved for camp year/)).toBeNull();
  expect(m.ga).not.toHaveBeenCalled();
});

it("starts principles consent unchecked and provides the actual official principles link", () => {
  render(<InterestForm />);
  const checkbox = screen.getByLabelText(/I agree to follow Burning Man/) as HTMLInputElement;
  expect(checkbox.checked).toBe(false);
  expect(checkbox.required).toBe(true);
  expect(screen.getByRole("link", { name: "10 Principles" }).getAttribute("href")).toBe(
    "https://burningman.org/about-us/10-principles/",
  );
});

it("does not count recovered receipts as new leads across remounts", async () => {
  m.submit.mockResolvedValue({
    status: "success",
    message: "Previously saved application confirmed.",
    applicationId: "11111111-1111-4111-8111-111111111111",
    year: 2024,
    replayed: true,
  });
  for (let mount = 0; mount < 2; mount++) {
    const view = render(<InterestForm />);
    submitForm();
    await screen.findByText("Previously saved application confirmed.");
    view.unmount();
  }
  expect(m.capture).toHaveBeenCalledTimes(2);
  expect(m.ga).not.toHaveBeenCalled();
});
