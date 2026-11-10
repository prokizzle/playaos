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
    dues: {
      // Wrap array fixtures in the { data, nextCursor } envelope the real client returns (PLA-779).
      list: (...args: unknown[]) =>
        Promise.resolve(mocks.duesList(...args)).then((r) => (Array.isArray(r) ? { data: r, nextCursor: null } : r)),
    },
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
    const { getByRole } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} />));
    expect(getByRole("button", { name: /pay dues/i })).toBeInTheDocument();
  });

  it("fetches the Crowded URL on mount and enables the button", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    const { getByRole } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} />));
    await waitFor(() => expect(mocks.paymentsPage).toHaveBeenCalledWith(MEMBER_ID));
    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
  });

  it("opens the payment URL in a new tab on click", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    const { getByRole } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} />));
    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
    fireEvent.click(getByRole("button", { name: /pay dues/i }));
    expect(openSpy).toHaveBeenCalledWith(PAYMENT_URL, "_blank", "noopener,noreferrer");
  });

  it("polls dues status and fires onSuccess when balance transitions to paid", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    mocks.duesList.mockResolvedValue(UNPAID_DUES);
    const onSuccess = vi.fn();
    const { getByRole } = render(
      withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} onSuccess={onSuccess} />),
    );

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
    const { getByRole } = render(
      withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} onSuccess={onSuccess} />),
    );

    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
    fireEvent.click(getByRole("button", { name: /pay dues/i }));

    // Several polls go by, dues stay paid (no transition).
    await act(async () => {
      await vi.advanceTimersByTimeAsync(30_000);
    });

    expect(onSuccess).not.toHaveBeenCalled();
  });

  describe("two events in the same year (playa-0i3qp.11.10)", () => {
    const eventRow = (eventId: string, paid: boolean) => ({
      userId: MEMBER_ID,
      year: 2026,
      eventId,
      paymentStatus: paid ? "paid" : "unpaid",
      amountOwed: "100",
      amountPaid: paid ? "100" : "0",
      balance: paid ? "0" : "100",
    });

    it("fires onSuccess when the requested event becomes paid", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
      mocks.duesList.mockResolvedValue([eventRow("event-burn", true), eventRow("event-spring", false)]);
      const onSuccess = vi.fn();
      const { getByRole } = render(
        withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} eventId="event-spring" onSuccess={onSuccess} />),
      );

      await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
      expect(mocks.duesList).toHaveBeenCalledWith(
        expect.objectContaining({ eventId: "event-spring" }),
        expect.anything(),
      );
      fireEvent.click(getByRole("button", { name: /pay dues/i }));

      mocks.duesList.mockResolvedValue([eventRow("event-burn", true), eventRow("event-spring", true)]);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(10_001);
      });

      await waitFor(() => expect(onSuccess).toHaveBeenCalledOnce());
    });

    it("ends the polling session when the scope changes, so a paid new scope never fires onSuccess", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
      // Event A stays unpaid; event B was paid before anyone clicked.
      mocks.duesList.mockResolvedValue([eventRow("event-a", false), eventRow("event-b", true)]);
      const onSuccess = vi.fn();
      const { getByRole, rerender } = render(
        withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} eventId="event-a" onSuccess={onSuccess} />),
      );

      await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
      fireEvent.click(getByRole("button", { name: /pay dues/i }));

      rerender(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} eventId="event-b" onSuccess={onSuccess} />));
      await waitFor(() =>
        expect(mocks.duesList).toHaveBeenCalledWith(expect.objectContaining({ eventId: "event-b" }), expect.anything()),
      );
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });

      expect(onSuccess).not.toHaveBeenCalled();
    });

    it("does not fire onSuccess because a sibling event in the same year is paid", async () => {
      vi.useFakeTimers({ shouldAdvanceTime: true });
      mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
      // The sibling is already paid; the requested event stays unpaid through every poll.
      mocks.duesList.mockResolvedValue([eventRow("event-burn", true), eventRow("event-spring", false)]);
      const onSuccess = vi.fn();
      const { getByRole } = render(
        withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} eventId="event-spring" onSuccess={onSuccess} />),
      );

      await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
      fireEvent.click(getByRole("button", { name: /pay dues/i }));
      await act(async () => {
        await vi.advanceTimersByTimeAsync(30_000);
      });

      expect(onSuccess).not.toHaveBeenCalled();
    });
  });

  it("times out after 5 minutes and shows the Refresh fallback", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    mocks.duesList.mockResolvedValue(UNPAID_DUES);
    const onError = vi.fn();
    const { getByRole, getByText } = render(
      withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} onError={onError} />),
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

  it("popup-blocked surfaces a retryable error — button stays enabled and onError fires", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    openSpy.mockReturnValue(null); // popup blocked
    const onError = vi.fn();
    const { getByRole } = render(
      withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} onError={onError} />),
    );

    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
    fireEvent.click(getByRole("button", { name: /pay dues/i }));

    await waitFor(() => expect(getByRole("alert")).toBeInTheDocument());
    expect(getByRole("alert").textContent).toMatch(/popup blocked/i);
    expect(onError).toHaveBeenCalledOnce();
    // Popup-blocked is retryable — the user can click again after allowing popups.
    expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled();
  });

  it("popup-blocked error clears on a successful retry", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    openSpy.mockReturnValueOnce(null).mockReturnValue({} as Window); // first blocked, then allowed
    const { getByRole, queryByRole } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} />));

    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
    fireEvent.click(getByRole("button", { name: /pay dues/i }));
    await waitFor(() => expect(getByRole("alert")).toBeInTheDocument());

    fireEvent.click(getByRole("button", { name: /pay dues/i }));
    await waitFor(() => expect(queryByRole("alert")).toBeNull());
  });

  it("rejects non-Crowded provider responses with a generic error and fires onError", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "givebutter", url: PAYMENT_URL, modalSupported: true });
    const onError = vi.fn();
    const { getByRole } = render(
      withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} onError={onError} />),
    );
    await waitFor(() => expect(getByRole("alert")).toBeInTheDocument());
    // User-facing message is generic — does not leak provider name details.
    expect(getByRole("alert").textContent).toMatch(/unable to load payment page/i);
    expect(getByRole("button", { name: /pay dues/i })).toBeDisabled();
    expect(onError).toHaveBeenCalledOnce();
  });

  it("payments.page() rejection surfaces a generic message and fires onError", async () => {
    mocks.paymentsPage.mockRejectedValue(new Error("internal: 500 server error"));
    const onError = vi.fn();
    const { getByRole } = render(
      withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} onError={onError} />),
    );
    await waitFor(() => expect(getByRole("alert")).toBeInTheDocument());
    // User-facing message is generic — internal error details do not leak.
    expect(getByRole("alert").textContent).toMatch(/unable to load payment page/i);
    expect(getByRole("alert").textContent).not.toMatch(/500/);
    expect(getByRole("button", { name: /pay dues/i })).toBeDisabled();
    expect(onError).toHaveBeenCalledOnce();
  });

  it("Pay Dues stays disabled until the initial dues fetch resolves", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    let resolveDues!: (rows: unknown) => void;
    mocks.duesList.mockImplementation(
      () =>
        new Promise((r) => {
          resolveDues = r as typeof resolveDues;
        }),
    );

    const { getByRole } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} />));

    // Even after payments.page() resolves, dues is still loading → button disabled.
    await waitFor(() => expect(mocks.paymentsPage).toHaveBeenCalled());
    expect(getByRole("button", { name: /pay dues/i })).toBeDisabled();

    // Once dues resolves, the button enables.
    await act(async () => {
      resolveDues(UNPAID_DUES);
    });
    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
  });

  it("merges appearance.elements['crowdedPaymentWidget.button'] onto the button", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    const { getByRole } = render(
      withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} />, {
        elements: { "crowdedPaymentWidget.button": "custom-pay-btn" },
      }),
    );
    await waitFor(() => expect(mocks.paymentsPage).toHaveBeenCalled());
    expect(getByRole("button", { name: /pay dues/i }).className).toContain("custom-pay-btn");
  });

  it("merges appearance.elements['crowdedPaymentWidget.card'] onto the outer container", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    const { container } = render(
      withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} />, {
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
    const { getByRole, queryByText } = render(withProvider(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} />));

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
    expect(() => render(<CrowdedPaymentWidget memberId={MEMBER_ID} year={2026} />)).toThrow(/PlayaOSProvider/);
    spy.mockRestore();
  });
});
