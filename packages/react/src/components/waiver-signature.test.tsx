import { fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { activeWaiver } = vi.hoisted(() => ({ activeWaiver: vi.fn() }));

vi.mock("../hooks/use-active-waiver.js", () => ({ useActiveWaiver: activeWaiver }));
vi.mock("../hooks/use-sign-waiver.js", () => ({
  useSignWaiver: () => ({ mutateAsync: vi.fn(), isPending: false, isError: false, error: null }),
}));
vi.mock("./waiver-renderer.js", () => ({ WaiverRenderer: () => null }));

const { WaiverSignature } = await import("./waiver-signature");

const loaded = (id: string) => ({ data: { id, content: `Waiver ${id}` }, isLoading: false, error: null });
const loading = { data: undefined, isLoading: true, error: null };

function view(eventId: string) {
  return (
    <WaiverSignature orgId="camp-1" applicationId="app-1" signerName="Pat Doe" eventId={eventId} onSigned={vi.fn()} />
  );
}

const signButton = () => screen.getByRole("button", { name: "Sign Waiver" }) as HTMLButtonElement;

describe("WaiverSignature", () => {
  beforeEach(() => {
    activeWaiver.mockReset();
    // jsdom has no canvas; the flow only needs a context to record a stroke.
    vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
      beginPath: vi.fn(),
      moveTo: vi.fn(),
      lineTo: vi.fn(),
      stroke: vi.fn(),
      clearRect: vi.fn(),
    } as unknown as CanvasRenderingContext2D);
  });

  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("starts a fresh signature when the event changes (playa-0i3qp.11.3.20)", () => {
    activeWaiver.mockImplementation((_orgId: string, opts?: { eventId?: string }) =>
      opts?.eventId === "ev-a" ? loaded("waiver-a") : loading,
    );
    const { rerender } = render(view("ev-a"));
    fireEvent.mouseDown(document.querySelector("canvas") as HTMLCanvasElement, { clientX: 5, clientY: 5 });
    expect(signButton().disabled).toBe(false);

    // Event B is not cached yet: the canvas unmounts while its waiver loads.
    rerender(view("ev-b"));
    expect(screen.getByText("Loading waiver...")).toBeTruthy();

    activeWaiver.mockImplementation(() => loaded("waiver-b"));
    rerender(view("ev-b"));
    expect(signButton().disabled).toBe(true);
  });

  it("starts a fresh signature when switching to an already-loaded event", () => {
    activeWaiver.mockImplementation((_orgId: string, opts?: { eventId?: string }) =>
      loaded(opts?.eventId === "ev-a" ? "waiver-a" : "waiver-b"),
    );
    const { rerender } = render(view("ev-a"));
    fireEvent.mouseDown(document.querySelector("canvas") as HTMLCanvasElement, { clientX: 5, clientY: 5 });
    expect(signButton().disabled).toBe(false);

    rerender(view("ev-b"));
    expect(signButton().disabled).toBe(true);
  });
});
