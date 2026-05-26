import type { ReactNode } from "react";

import { act, fireEvent, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { PlayaOSProvider } from "../PlayaOSProvider";
import { GivebutterPaymentWidget } from "./GivebutterPaymentWidget";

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
const PAYMENT_URL = `https://givebutter.com/c/test?utm_source=playaos&playaos_member=${MEMBER_ID}`;
const PAYMENT_ORIGIN = new URL(PAYMENT_URL).origin;
const ATTACKER_PAYMENT_URL = `https://attacker.example.com/c/test?playaos_member=${MEMBER_ID}`;

function withProvider(children: ReactNode, appearance?: { elements?: Record<string, string> }) {
  return (
    <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp" appearance={appearance}>
      {children}
    </PlayaOSProvider>
  );
}

interface OpenedModalHandles {
  readonly onSuccess: ReturnType<typeof vi.fn>;
  readonly onError: ReturnType<typeof vi.fn>;
}

// Mounts the widget with the standard Givebutter mock, waits for the URL
// fetch, then clicks the button to open the modal. Returns the success/error
// callback spies so individual tests can assert against them.
async function renderAndOpenModal(): Promise<OpenedModalHandles> {
  mocks.paymentsPage.mockResolvedValue({ provider: "givebutter", url: PAYMENT_URL, modalSupported: true });
  const onSuccess = vi.fn();
  const onError = vi.fn();
  render(withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} onSuccess={onSuccess} onError={onError} />));
  await waitFor(() => expect(mocks.paymentsPage).toHaveBeenCalled());
  const btn = document.querySelector("button[aria-label='Pay dues via Givebutter']") as HTMLButtonElement;
  // Wait for the state update to enable the button before clicking (API call resolves before setState propagates).
  await waitFor(() => expect(btn.disabled).toBe(false));
  fireEvent.click(btn);
  await waitFor(() => expect(document.querySelector("iframe[title='Givebutter payment']")).not.toBeNull());
  return { onSuccess, onError };
}

// jsdom doesn't implement HTMLDialogElement.showModal / close. Capture the
// originals so we can restore them in afterEach — vi.restoreAllMocks() does
// NOT revert direct prototype assignments, which would otherwise leak the
// stubs into other test files in the same vitest worker.
//
// In jsdom the originals are typically `undefined`, so we track whether the
// property was *present* at all separately from its value — restoring an
// `undefined` original means deleting the stub property, not reassigning it.
let hadShowModal = false;
let hadClose = false;
let originalShowModal: HTMLDialogElement["showModal"] | undefined;
let originalClose: HTMLDialogElement["close"] | undefined;

function stubDialog() {
  hadShowModal = Object.hasOwn(HTMLDialogElement.prototype, "showModal");
  hadClose = Object.hasOwn(HTMLDialogElement.prototype, "close");
  originalShowModal = HTMLDialogElement.prototype.showModal;
  originalClose = HTMLDialogElement.prototype.close;
  HTMLDialogElement.prototype.showModal = vi.fn(function (this: HTMLDialogElement) {
    this.setAttribute("open", "");
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.removeAttribute("open");
    this.dispatchEvent(new Event("close"));
  });
}

function restoreDialog() {
  if (hadShowModal && originalShowModal) {
    HTMLDialogElement.prototype.showModal = originalShowModal;
  } else {
    // Original property didn't exist (jsdom default) — delete the stub so
    // it doesn't leak into other test files.
    delete (HTMLDialogElement.prototype as Partial<HTMLDialogElement>).showModal;
  }
  if (hadClose && originalClose) {
    HTMLDialogElement.prototype.close = originalClose;
  } else {
    delete (HTMLDialogElement.prototype as Partial<HTMLDialogElement>).close;
  }
}

// Build a postMessage event that the widget will accept: matching origin,
// and source = the iframe's contentWindow. jsdom MessageEvent doesn't allow
// setting source via the constructor options, so dispatch via the iframe's
// own contentWindow which makes event.source point at it naturally — but
// since jsdom doesn't bubble cross-frame messages either, we forge the
// MessageEvent and override the `source` getter.
function postFromIframe(data: unknown) {
  const iframe = document.querySelector("iframe[title='Givebutter payment']") as HTMLIFrameElement | null;
  const event = new MessageEvent("message", { data, origin: PAYMENT_ORIGIN });
  Object.defineProperty(event, "source", { value: iframe?.contentWindow ?? null });
  globalThis.dispatchEvent(event);
}

beforeEach(() => {
  mocks.duesList.mockReset();
  mocks.paymentsPage.mockReset();
  mocks.duesList.mockResolvedValue([]);
  stubDialog();
});

afterEach(() => {
  restoreDialog();
  vi.restoreAllMocks();
});

describe("GivebutterPaymentWidget", () => {
  it("renders the Pay Dues button", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "givebutter", url: PAYMENT_URL, modalSupported: true });
    const { getByRole } = render(withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} />));
    expect(getByRole("button", { name: /pay dues/i })).toBeInTheDocument();
  });

  it("fetches payment URL on mount and enables the button", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "givebutter", url: PAYMENT_URL, modalSupported: true });
    const { getByRole } = render(withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} />));

    await waitFor(() => expect(mocks.paymentsPage).toHaveBeenCalledWith(MEMBER_ID));
    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
  });

  it("opens the modal with the payment URL iframe on click", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "givebutter", url: PAYMENT_URL, modalSupported: true });
    const { getByRole, getByTitle } = render(withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} />));

    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
    fireEvent.click(getByRole("button", { name: /pay dues/i }));

    await waitFor(() => expect(getByTitle("Givebutter payment")).toBeInTheDocument());
    expect((getByTitle("Givebutter payment") as HTMLIFrameElement).src).toBe(PAYMENT_URL);
  });

  it("iframe has restrictive sandbox + referrerPolicy attributes", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "givebutter", url: PAYMENT_URL, modalSupported: true });
    const { getByRole, getByTitle } = render(withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} />));
    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
    fireEvent.click(getByRole("button", { name: /pay dues/i }));
    const iframe = (await waitFor(() => getByTitle("Givebutter payment"))) as HTMLIFrameElement;
    // jsdom doesn't expose iframe.sandbox as a DOMTokenList — read the attribute directly.
    const sandbox = iframe.getAttribute("sandbox") ?? "";
    const tokens = new Set(sandbox.split(/\s+/).filter(Boolean));
    expect(tokens.has("allow-scripts")).toBe(true);
    expect(tokens.has("allow-forms")).toBe(true);
    expect(tokens.has("allow-same-origin")).toBe(true);
    expect(tokens.has("allow-top-navigation")).toBe(false);
    expect(iframe.getAttribute("referrerpolicy")).toBe("strict-origin-when-cross-origin");
  });

  it("fires onSuccess and refetches dues status on Givebutter success postMessage", async () => {
    const { onSuccess } = await renderAndOpenModal();

    await act(async () => {
      postFromIframe({ type: "givebutter:donation:success" });
    });

    expect(onSuccess).toHaveBeenCalledOnce();
    // dues refetch fires (list called again after initial mount fetch)
    await waitFor(() => expect(mocks.duesList).toHaveBeenCalled());
  });

  it("ignores postMessage from a different origin (origin spoof guard)", async () => {
    const { onSuccess } = await renderAndOpenModal();

    // Spoofed message from an attacker origin — must be rejected.
    await act(async () => {
      const event = new MessageEvent("message", {
        data: { type: "givebutter:donation:success" },
        origin: "https://attacker.example.com",
      });
      const iframe = document.querySelector("iframe[title='Givebutter payment']") as HTMLIFrameElement;
      Object.defineProperty(event, "source", { value: iframe.contentWindow });
      globalThis.dispatchEvent(event);
    });

    expect(onSuccess).not.toHaveBeenCalled();
  });

  it("fires onError on Givebutter error postMessage without disabling the retry button", async () => {
    const { onError } = await renderAndOpenModal();

    await act(async () => {
      postFromIframe({ type: "givebutter:donation:error" });
    });

    expect(onError).toHaveBeenCalledOnce();
    expect(onError.mock.calls[0]?.[0]).toBeInstanceOf(Error);
    // Payment errors must NOT disable the button — user should be able to retry.
    const btn = document.querySelector("button[aria-label='Pay dues via Givebutter']") as HTMLButtonElement;
    expect(btn.disabled).toBe(false);
  });

  it("shows an error message when payments.page() rejects", async () => {
    mocks.paymentsPage.mockRejectedValue(new Error("network error"));
    const { getByRole } = render(withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} />));

    await waitFor(() => expect(getByRole("alert")).toBeInTheDocument());
    expect(getByRole("button", { name: /pay dues/i })).toBeDisabled();
  });

  it("clears prior payment URL when memberId changes", async () => {
    const FIRST = `https://givebutter.com/c/first?playaos_member=11111111-1111-1111-1111-111111111111`;
    const SECOND = `https://givebutter.com/c/second?playaos_member=22222222-2222-2222-2222-222222222222`;
    mocks.paymentsPage
      .mockResolvedValueOnce({ provider: "givebutter", url: FIRST, modalSupported: true })
      .mockResolvedValueOnce({ provider: "givebutter", url: SECOND, modalSupported: true });

    const { rerender, getByRole, getByTitle } = render(
      withProvider(<GivebutterPaymentWidget memberId="11111111-1111-1111-1111-111111111111" />),
    );
    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());

    rerender(withProvider(<GivebutterPaymentWidget memberId="22222222-2222-2222-2222-222222222222" />));

    await waitFor(() => expect(mocks.paymentsPage).toHaveBeenCalledTimes(2));
    // Wait for the second fetch's state update to propagate before clicking.
    await waitFor(() => expect(getByRole("button", { name: /pay dues/i })).not.toBeDisabled());
    fireEvent.click(getByRole("button", { name: /pay dues/i }));
    await waitFor(() => expect((getByTitle("Givebutter payment") as HTMLIFrameElement).src).toBe(SECOND));
  });

  it("merges appearance.elements['givebutterPaymentWidget.button'] onto the button", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "givebutter", url: PAYMENT_URL, modalSupported: true });
    const { getByRole } = render(
      withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} />, {
        elements: { "givebutterPaymentWidget.button": "custom-pay-btn" },
      }),
    );
    await waitFor(() => expect(mocks.paymentsPage).toHaveBeenCalled());
    expect(getByRole("button", { name: /pay dues/i }).className).toContain("custom-pay-btn");
  });

  it("merges appearance.elements['givebutterPaymentWidget.card'] onto the outer container", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "givebutter", url: PAYMENT_URL, modalSupported: true });
    const { container } = render(
      withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} />, {
        elements: { "givebutterPaymentWidget.card": "custom-card" },
      }),
    );
    await waitFor(() => expect(mocks.paymentsPage).toHaveBeenCalled());
    expect(container.querySelector(".custom-card")).not.toBeNull();
  });

  it("rejects non-Givebutter provider responses with a fetch error", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "crowded", url: PAYMENT_URL, modalSupported: false });
    const { getByRole } = render(withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} />));
    await waitFor(() => expect(getByRole("alert")).toBeInTheDocument());
    expect(getByRole("button", { name: /pay dues/i })).toBeDisabled();
  });

  it("rejects modalSupported:false responses with a fetch error", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "givebutter", url: PAYMENT_URL, modalSupported: false });
    const { getByRole } = render(withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} />));
    await waitFor(() => expect(getByRole("alert")).toBeInTheDocument());
    expect(getByRole("button", { name: /pay dues/i })).toBeDisabled();
  });

  it("rejects non-allowlisted payment URLs before rendering an iframe", async () => {
    mocks.paymentsPage.mockResolvedValue({
      provider: "givebutter",
      url: ATTACKER_PAYMENT_URL,
      modalSupported: true,
    });
    const { getByRole, queryByTitle } = render(withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} />));

    await waitFor(() => expect(getByRole("alert")).toBeInTheDocument());

    expect(getByRole("button", { name: /pay dues/i })).toBeDisabled();
    expect(queryByTitle("Givebutter payment")).not.toBeInTheDocument();
  });

  it("rejects data: payment URLs before rendering an iframe", async () => {
    mocks.paymentsPage.mockResolvedValue({
      provider: "givebutter",
      url: "data:text/html,<script>parent.postMessage({type:'success'}, '*')</script>",
      modalSupported: true,
    });
    const { getByRole, queryByTitle } = render(withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} />));

    await waitFor(() => expect(getByRole("alert")).toBeInTheDocument());

    expect(getByRole("button", { name: /pay dues/i })).toBeDisabled();
    expect(queryByTitle("Givebutter payment")).not.toBeInTheDocument();
  });

  it("rejects http: Givebutter payment URLs before rendering an iframe", async () => {
    mocks.paymentsPage.mockResolvedValue({
      provider: "givebutter",
      url: `http://givebutter.com/c/test?playaos_member=${MEMBER_ID}`,
      modalSupported: true,
    });
    const { getByRole, queryByTitle } = render(withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} />));

    await waitFor(() => expect(getByRole("alert")).toBeInTheDocument());

    expect(getByRole("button", { name: /pay dues/i })).toBeDisabled();
    expect(queryByTitle("Givebutter payment")).not.toBeInTheDocument();
  });

  it("sets aria-modal on the dialog", async () => {
    mocks.paymentsPage.mockResolvedValue({ provider: "givebutter", url: PAYMENT_URL, modalSupported: true });
    const { container } = render(withProvider(<GivebutterPaymentWidget memberId={MEMBER_ID} />));
    await waitFor(() => expect(mocks.paymentsPage).toHaveBeenCalled());
    const dialog = container.querySelector("dialog");
    // <dialog> has implicit role="dialog"; we add aria-modal explicitly
    // because some screen readers don't infer modal semantics from showModal().
    expect(dialog?.getAttribute("aria-modal")).toBe("true");
    expect(dialog?.tagName).toBe("DIALOG");
  });

  it("restores focus to the trigger button when the dialog closes", async () => {
    await renderAndOpenModal();
    const btn = document.querySelector("button[aria-label='Pay dues via Givebutter']") as HTMLButtonElement;
    // Modal is open — close via the close button to trigger native close → onDialogClose
    const closeBtn = document.querySelector("button[aria-label='Close']") as HTMLButtonElement;
    await act(async () => {
      fireEvent.click(closeBtn);
    });
    expect(document.activeElement).toBe(btn);
  });

  it("throws when used outside <PlayaOSProvider>", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => render(<GivebutterPaymentWidget memberId={MEMBER_ID} />)).toThrow(/PlayaOSProvider/);
    spy.mockRestore();
  });
});
