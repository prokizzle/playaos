import type { ReactNode } from "react";

import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayaOSProvider } from "../PlayaOSProvider";
import { CrowdedPaymentWidget } from "./CrowdedPaymentWidget";

const mocks = vi.hoisted(() => ({
  duesList: vi.fn(),
  paymentsPage: vi.fn(),
}));

vi.mock("@playaos/api-client", () => ({
  createClient: () => ({
    dues: { list: mocks.duesList },
    payments: { page: mocks.paymentsPage },
  }),
  ApiClientError: class ApiClientError extends Error {},
}));

const MEMBER_ID = "aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee";
const PAYMENT_URL = `https://crowded.com/pay/abc?external_reference=${MEMBER_ID}`;

const UNPAID_DUES = [
  { userId: MEMBER_ID, year: 2026, paymentStatus: "unpaid", amountOwed: "100", amountPaid: "0", balance: "100" },
];
const PAID_DUES = [
  { userId: MEMBER_ID, year: 2026, paymentStatus: "paid", amountOwed: "100", amountPaid: "100", balance: "0" },
];

function withProvider(children: ReactNode, appearance?: { elements?: Record<string, string> }) {
  return (
    <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp" appearance={appearance}>
      {children}
    </PlayaOSProvider>
  );
}

let openSpy: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
  mocks.duesList.mockReset();
  mocks.paymentsPage.mockReset();
  mocks.duesList.mockResolvedValue(UNPAID_DUES);
  // Stub window.open — jsdom's implementation returns null by default and
  // logs a noisy "Not implemented" warning. Mocking returns a non-null
  // sentinel so the widget treats the open as successful.
  openSpy = vi.spyOn(globalThis, "open").mockReturnValue({} as Window);
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("CrowdedPaymentWidget", () => {
  it("renders the Pay Dues button", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    const { getByRole } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} />));
    expect(getByRole("button", { name: /pay dues/i })).toBeInTheDocument();
  });

  it("fetches the Crowded URL on mount and enables the button", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    const { getByRole } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} />));
    await waitFor(() => expect(mocks.paymentsPage).toHaveBeenCalledWith(MEMBER_ID));
    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
  });

  it("opens the payment URL in a new tab on click", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    const { getByRole } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} />));
    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
    fireEvent.click(getByRole("button", { name: /pay dues/i }));
    expect(openSpy).toHaveBeenCalledWith(PAYMENT_URL, "_blank", "noopener,noreferrer");
  });

  it("polls dues status and fires onSuccess when balance transitions to paid", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    mocks.duesList.mockResolvedValue(UNPAID_DUES);
    const onSuccess = vi.fn();
    const { getByRole } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} onSuccess={onSuccess} />));

    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
    fireEvent.click(getByRole("button", { name: /pay dues/i }));

    // Simulate the user completing the payment on Crowded — next poll
    // returns PAID_DUES.
    mocks.duesList.mockResolvedValue(PAID_DUES);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(10_001);
    });

    await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
  });

  it("does not fire onSuccess if member was already paid before clicking", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    mocks.duesList.mockResolvedValue(PAID_DUES);
    const onSuccess = vi.fn();
    const { getByRole } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} onSuccess={onSuccess} />));

    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
    fireEvent.click(getByRole("button", { name: /pay dues/i }));

    // Several polls go by, dues stay paid (no transition).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("times out after 5 minutes and shows the Refresh fallback", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    mocks.duesList.mockResolvedValue(UNPAID_DUES);
    const onError = vi.fn();
    const { getByRole, getByText } = render(
      withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} onError={onError} />),
    );

    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
    fireEvent.click(getByRole("button", { name: /pay dues/i }));

    // Advance past the 5-minute timeout.
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 100);
    });

    await waitFor(() => expect(getByText(/may still be processing/i)).toBeInTheDocument());
    expect(getByRole("button", { name: /refresh/i })).toBeInTheDocument();
    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
  });

  it("fetch error is surfaced and the button is disabled when popup is blocked", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    openSpy.mockReturnValue(null); // popup blocked
    const onError = vi.fn();
    const { getByRole } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} onError={onError} />));

    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
    fireEvent.click(getByRole("button", { name: /pay dues/i }));

    await waitFor(() => expect(getByRole("alert")).toBeInTheDocument());
    expect(onError).toHaveBeenCalledOnce();
    expect(getByRole("button", { name: /pay dues/i })).toBeDisabled();
  });

  it("rejects non-Crowded provider responses with a fetch error", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "givebutter", url: PAYMENT_URL, modalSupported: true });
    const { getByRole } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} />));
    await waitFor(() => expect(getByRole("alert")).toBeInTheDocument());
    expect(getByRole("button", { name: /pay dues/i })).toBeDisabled();
  });

  it("shows an error message when payments.page() rejects", async () => {
    mocks.paymentsPage.mockRejectedValue(new Error("network error"));
    const { getByRole } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} />));
    await waitFor(() => expect(getByRole("alert")).toBeInTheDocument());
    expect(getByRole("button", { name: /pay dues/i })).toBeDisabled();
  });

  it("merges appearance.elements['crowdedPaymentWidget.button'] onto the button", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    const { getByRole } = render(
      withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} />, {
        elements: { "crowdedPaymentWidget.button": "custom-pay-btn" },
      }),
    );
    await waitFor(() => expect(mocks.paymentsPage).toHaveBeenCalled());
    expect(getByRole("button", { name: /pay dues/i }).className).toContain("custom-pay-btn");
  });

  it("merges appearance.elements['crowdedPaymentWidget.card'] onto the outer container", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    const { container } = render(
      withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} />, {
        elements: { "crowdedPaymentWidget.card": "custom-card" },
      }),
    );
    await waitFor(() => expect(mocks.paymentsPage).toHaveBeenCalled());
    expect(container.querySelector(".custom-card")).not.toBeNull();
  });

  it("Refresh button calls refetch and clears the timeout state", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    mocks.duesList.mockResolvedValue(UNPAID_DUES);
    const { getByRole, queryByText } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} />));

    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
    fireEvent.click(getByRole("button", { name: /pay dues/i }));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(5 * 60 * 1000 + 100);
    });
    await waitFor(() => expect(getByRole("button", { name: /refresh/i })).toBeInTheDocument());

    const callsBefore = mocks.duesList.mock.calls.length;
    fireEvent.click(getByRole("button", { name: /refresh/i }));
    expect(mocks.duesList.mock.calls.length).toBeGreaterThan(callsBefore);
    await waitFor(() => expect(queryByText(/may still be processing/i)).toBeNull());
  });

  it("throws when used outside <PlayaOSProvider>", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(<CrowdedPaymentWidget memberId={MEMBER_ID} />)).toThrow(/PlayaOSProvider/);
    spy.mockRestore();
  });
});
