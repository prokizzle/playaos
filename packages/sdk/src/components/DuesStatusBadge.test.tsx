import type { ReactNode } from "react";

import { render, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayaOSProvider } from "../PlayaOSProvider";
import { DuesStatusBadge } from "./DuesStatusBadge";

const mocks = vi.hoisted(() => ({
  duesList: vi.fn(),
}));

vi.mock("@playaos/api-client", () => ({
  createClient: () => ({
    dues: {
      // The real client returns a { data, nextCursor } envelope (PLA-779). Wrap the array
      // fixtures these tests provide so the component's hook unwraps the page correctly.
      list: (...args: unknown[]) =>
        Promise.resolve(mocks.duesList(...args)).then((r) => (Array.isArray(r) ? { data: r, nextCursor: null } : r)),
    },
  }),
  ApiClientError: class ApiClientError extends Error {},
}));

function withProvider(children: ReactNode, appearance?: { elements?: Record<string, string> }) {
  return (
    <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp" appearance={appearance}>
      {children}
    </PlayaOSProvider>
  );
}

beforeEach(() => {
  mocks.duesList.mockReset();
});

afterEach(() => {
  vi.useRealTimers();
});

describe("DuesStatusBadge", () => {
  it("renders 'Paid' when balance is zero with amount owed", async () => {
    mocks.duesList.mockResolvedValue([
      { userId: "m1", year: 2026, paymentStatus: "paid", amountOwed: "100", amountPaid: "100", balance: "0" },
    ]);
    const { getByText, container } = render(withProvider(<DuesStatusBadge memberId="m1" year={2026} />));
    await waitFor(() => expect(getByText("Paid")).toBeInTheDocument());
    expect(container.querySelector('[data-variant="paid"]')).not.toBeNull();
    expect(getByText("$100")).toBeInTheDocument();
  });

  it("renders 'Partial' when some paid and balance remaining", async () => {
    mocks.duesList.mockResolvedValue([
      { userId: "m1", year: 2026, paymentStatus: "partial", amountOwed: "100", amountPaid: "40", balance: "60" },
    ]);
    const { getByText, container } = render(withProvider(<DuesStatusBadge memberId="m1" year={2026} />));
    await waitFor(() => expect(getByText("Partial")).toBeInTheDocument());
    expect(container.querySelector('[data-variant="partial"]')).not.toBeNull();
    expect(getByText("$40 / $100")).toBeInTheDocument();
  });

  it("renders 'Unpaid' when nothing paid and amount owed", async () => {
    mocks.duesList.mockResolvedValue([
      { userId: "m1", year: 2026, paymentStatus: "unpaid", amountOwed: "100", amountPaid: "0", balance: "100" },
    ]);
    const { getByText, container } = render(withProvider(<DuesStatusBadge memberId="m1" year={2026} />));
    await waitFor(() => expect(getByText("Unpaid")).toBeInTheDocument());
    expect(container.querySelector('[data-variant="unpaid"]')).not.toBeNull();
    expect(getByText("$100 owed")).toBeInTheDocument();
  });

  it("renders 'No dues' for an empty result list", async () => {
    mocks.duesList.mockResolvedValue([]);
    const { getByText, container } = render(withProvider(<DuesStatusBadge memberId="m1" year={2026} />));
    await waitFor(() => expect(getByText("No dues")).toBeInTheDocument());
    expect(container.querySelector('[data-variant="no-dues"]')).not.toBeNull();
  });

  it("renders 'No dues' when amountOwed is zero (member has no dues this year)", async () => {
    mocks.duesList.mockResolvedValue([
      { userId: "m1", year: 2026, paymentStatus: null, amountOwed: "0", amountPaid: "0", balance: "0" },
    ]);
    const { getByText } = render(withProvider(<DuesStatusBadge memberId="m1" year={2026} />));
    await waitFor(() => expect(getByText("No dues")).toBeInTheDocument());
  });

  it("shows the requested year's annual row, not the latest year", async () => {
    mocks.duesList.mockResolvedValue([
      { userId: "m1", year: 2024, paymentStatus: "paid", amountOwed: "80", amountPaid: "80", balance: "0" },
      { userId: "m1", year: 2026, paymentStatus: "unpaid", amountOwed: "120", amountPaid: "0", balance: "120" },
      { userId: "m1", year: 2025, paymentStatus: "paid", amountOwed: "100", amountPaid: "100", balance: "0" },
    ]);
    const { getByText } = render(withProvider(<DuesStatusBadge memberId="m1" year={2025} />));
    await waitFor(() => expect(getByText("Paid")).toBeInTheDocument());
    expect(mocks.duesList).toHaveBeenCalledWith(
      expect.objectContaining({ userId: "m1", year: 2025 }),
      expect.anything(),
    );
  });

  describe("two events in the same year (playa-0i3qp.11.10)", () => {
    const rows = [
      {
        userId: "m1",
        year: 2026,
        eventId: "event-burn",
        paymentStatus: "paid",
        amountOwed: "300",
        amountPaid: "300",
        balance: "0",
      },
      {
        userId: "m1",
        year: 2026,
        eventId: "event-spring",
        paymentStatus: "unpaid",
        amountOwed: "75",
        amountPaid: "0",
        balance: "75",
      },
    ];

    it("shows the row for the eventId it was given", async () => {
      mocks.duesList.mockResolvedValue(rows);
      const { getByText } = render(withProvider(<DuesStatusBadge memberId="m1" eventId="event-spring" />));
      await waitFor(() => expect(getByText("Unpaid")).toBeInTheDocument());
      expect(getByText("$75 owed")).toBeInTheDocument();
      expect(mocks.duesList).toHaveBeenCalledWith(
        expect.objectContaining({ userId: "m1", eventId: "event-spring" }),
        expect.anything(),
      );
    });

    it("shows the other event's row for the other eventId", async () => {
      mocks.duesList.mockResolvedValue(rows);
      const { getByText } = render(withProvider(<DuesStatusBadge memberId="m1" eventId="event-burn" />));
      await waitFor(() => expect(getByText("Paid")).toBeInTheDocument());
    });

    it("forwards the year label for an undated event and still picks the row by eventId", async () => {
      // The API needs a year to label an event with no start date; it is not a row selector.
      mocks.duesList.mockResolvedValue([
        ...rows,
        { userId: "m1", year: 2026, paymentStatus: "paid", amountOwed: "50", amountPaid: "50", balance: "0" },
        {
          userId: "m1",
          year: 2026,
          eventId: "event-undated",
          paymentStatus: "unpaid",
          amountOwed: "40",
          amountPaid: "0",
          balance: "40",
        },
      ]);
      const { getByText } = render(withProvider(<DuesStatusBadge memberId="m1" eventId="event-undated" year={2026} />));
      await waitFor(() => expect(getByText("$40 owed")).toBeInTheDocument());
      expect(mocks.duesList).toHaveBeenCalledWith(
        { userId: "m1", eventId: "event-undated", year: 2026 },
        expect.anything(),
      );
    });

    it("does not treat an event's row as that year's annual dues", async () => {
      mocks.duesList.mockResolvedValue(rows);
      const { getByText } = render(withProvider(<DuesStatusBadge memberId="m1" year={2026} />));
      await waitFor(() => expect(getByText("No dues")).toBeInTheDocument());
    });
  });

  it("renders the loading variant before the fetch resolves", () => {
    let resolve!: (value: unknown[]) => void;
    mocks.duesList.mockImplementation(
      () =>
        new Promise((r) => {
          resolve = r as typeof resolve;
        }),
    );
    const { container, getByText } = render(withProvider(<DuesStatusBadge memberId="m1" year={2026} />));
    expect(getByText("…")).toBeInTheDocument();
    expect(container.querySelector('[data-variant="loading"]')).not.toBeNull();
    resolve([]); // cleanup
  });

  it("renders the error variant on fetch failure", async () => {
    mocks.duesList.mockRejectedValue(new Error("boom"));
    const { getByText, container } = render(withProvider(<DuesStatusBadge memberId="m1" year={2026} />));
    await waitFor(() => expect(container.querySelector('[data-variant="error"]')).not.toBeNull());
    expect(getByText("—")).toBeInTheDocument();
  });

  it("forwards `className` to the root element (consumer-side override)", async () => {
    mocks.duesList.mockResolvedValue([]);
    const { container } = render(
      withProvider(<DuesStatusBadge memberId="m1" year={2026} className="my-custom-class" />),
    );
    await waitFor(() => expect(container.querySelector('[data-variant="no-dues"]')).not.toBeNull());
    const root = container.querySelector('[data-variant="no-dues"]') as HTMLElement;
    expect(root.className).toContain("my-custom-class");
  });

  it("merges `appearance.elements['duesStatusBadge.root']` after default classes", async () => {
    mocks.duesList.mockResolvedValue([
      { userId: "m1", year: 2026, paymentStatus: "paid", amountOwed: "100", amountPaid: "100", balance: "0" },
    ]);
    const { container } = render(
      withProvider(<DuesStatusBadge memberId="m1" year={2026} />, {
        elements: { "duesStatusBadge.root": "custom-root" },
      }),
    );
    await waitFor(() => expect(container.querySelector('[data-variant="paid"]')).not.toBeNull());
    const root = container.querySelector('[data-variant="paid"]') as HTMLElement;
    // Default classes still present...
    expect(root.className).toContain("rounded-full");
    // ...and the appearance override comes AFTER (so tailwind-merge users
    // can rely on later-class-wins ordering).
    expect(root.className).toContain("custom-root");
    const rootClasses = root.className.split(/\s+/);
    expect(rootClasses.indexOf("custom-root")).toBeGreaterThan(rootClasses.indexOf("rounded-full"));
  });

  it("applies appearance slot classes to the label and amount sub-elements", async () => {
    mocks.duesList.mockResolvedValue([
      { userId: "m1", year: 2026, paymentStatus: "partial", amountOwed: "100", amountPaid: "40", balance: "60" },
    ]);
    const { container } = render(
      withProvider(<DuesStatusBadge memberId="m1" year={2026} />, {
        elements: {
          "duesStatusBadge.label": "label-override",
          "duesStatusBadge.amount": "amount-override",
        },
      }),
    );
    await waitFor(() => expect(container.querySelector('[data-variant="partial"]')).not.toBeNull());
    const root = container.querySelector('[data-variant="partial"]') as HTMLElement;
    const labelEl = within(root).getByText("Partial");
    const amountEl = within(root).getByText("$40 / $100");
    expect(labelEl.className).toContain("label-override");
    expect(amountEl.className).toContain("amount-override");
  });

  it("renders cents accurately — does not round $100.50 to $101", async () => {
    mocks.duesList.mockResolvedValue([
      {
        userId: "m1",
        year: 2026,
        paymentStatus: "partial",
        amountOwed: "100.50",
        amountPaid: "40.25",
        balance: "60.25",
      },
    ]);
    const { getByText } = render(withProvider(<DuesStatusBadge memberId="m1" year={2026} />));
    await waitFor(() => expect(getByText("Partial")).toBeInTheDocument());
    expect(getByText("$40.25 / $100.50")).toBeInTheDocument();
  });

  it("strips trailing .00 on whole-dollar amounts", async () => {
    mocks.duesList.mockResolvedValue([
      { userId: "m1", year: 2026, paymentStatus: "paid", amountOwed: "100", amountPaid: "100.00", balance: "0" },
    ]);
    const { getByText } = render(withProvider(<DuesStatusBadge memberId="m1" year={2026} />));
    await waitFor(() => expect(getByText("Paid")).toBeInTheDocument());
    expect(getByText("$100")).toBeInTheDocument();
  });

  it("renders 'No dues' (not stuck loading) when memberId is empty", async () => {
    // useDuesStatus stays in "idle" when memberId === "" (PLA-457). The
    // badge should map idle → no-dues so a parent component still loading
    // its id doesn't see a stuck loading pill.
    mocks.duesList.mockResolvedValue([]);
    const { container, getByText } = render(withProvider(<DuesStatusBadge memberId="" year={2026} />));
    expect(getByText("No dues")).toBeInTheDocument();
    expect(container.querySelector('[data-variant="no-dues"]')).not.toBeNull();
    expect(mocks.duesList).not.toHaveBeenCalled();
  });

  it("throws when used outside <PlayaOSProvider>", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(<DuesStatusBadge memberId="m1" year={2026} />)).toThrow(/PlayaOSProvider/);
    spy.mockRestore();
  });
});
