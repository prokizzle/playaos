import { render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { PlayaosDeferredError } from "@/lib/playaos/legacy-only";

import { GivebutterWidget } from "./givebutter-widget";

const mockGetUser = vi.hoisted(() => vi.fn());
const mockProfileMaybeSingle = vi.hoisted(() => vi.fn());

vi.mock("@/lib/supabase/client", () => ({
  createClient: () => ({
    auth: { getUser: mockGetUser },
    from: () => ({
      select: () => ({ eq: () => ({ maybeSingle: mockProfileMaybeSingle }) }),
    }),
  }),
}));

beforeEach(() => {
  mockGetUser.mockResolvedValue({ data: { user: null } });
  mockProfileMaybeSingle.mockResolvedValue({ data: null });
});

describe("GivebutterWidget payment email notice", () => {
  it("shows the profile email the payment will be matched on", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1", email: "auth@example.com" } } });
    mockProfileMaybeSingle.mockResolvedValue({ data: { email: "profile@example.com" } });

    render(<GivebutterWidget widgetId="abc123" backend="legacy" />);

    // profiles.email is what the payment webhook matches on — prefer it over the auth email.
    expect(await screen.findByText("profile@example.com")).toBeInTheDocument();
  });

  it("falls back to the auth email when the profile has none", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1", email: "auth@example.com" } } });
    mockProfileMaybeSingle.mockResolvedValue({ data: { email: null } });

    render(<GivebutterWidget widgetId="abc123" backend="legacy" />);

    expect(await screen.findByText("auth@example.com")).toBeInTheDocument();
  });

  it("shows no notice when the profile lookup errors", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1", email: "auth@example.com" } } });
    mockProfileMaybeSingle.mockResolvedValue({ data: null, error: { message: "boom" } });

    const { container } = render(<GivebutterWidget widgetId="abc123" backend="legacy" />);

    // maybeSingle() reports errors in `error` rather than throwing. Falling back to
    // the auth email here would risk naming an address the webhook won't match on,
    // which is worse than saying nothing.
    await waitFor(() => expect(container.querySelector("givebutter-widget")).not.toBeNull());
    expect(screen.queryByRole("note")).toBeNull();
    expect(screen.queryByText("auth@example.com")).toBeNull();
  });

  it("renders the widget without a notice for a signed-out visitor", async () => {
    const { container } = render(<GivebutterWidget widgetId="abc123" backend="legacy" />);

    await waitFor(() => expect(container.querySelector("givebutter-widget")).not.toBeNull());
    expect(screen.queryByRole("note")).toBeNull();
  });
});

describe("GivebutterWidget", () => {
  const getWidgetId = (widgetId: string): string | null => {
    const { container } = render(<GivebutterWidget widgetId={widgetId} backend="legacy" />);
    return container.querySelector("givebutter-widget")?.getAttribute("id") ?? null;
  };

  it("renders the widget with an unchanged alphanumeric ID", () => {
    expect(getWidgetId("abc123")).toBe("abc123");
  });

  it("renders the widget with a sanitized ID", () => {
    expect(getWidgetId('abc-123"><script>')).toBe("abc123script");
  });

  it("strips Unicode characters while preserving ASCII alphanumerics", () => {
    expect(getWidgetId("éABC🚀123")).toBe("ABC123");
  });

  it("strips interior whitespace", () => {
    expect(getWidgetId("abc 123")).toBe("abc123");
  });

  it("strips surrounding whitespace", () => {
    expect(getWidgetId("  abc123  ")).toBe("abc123");
  });

  it("preserves very long IDs", () => {
    const longId = "A".repeat(128);

    expect(getWidgetId(longId)).toBe(longId);
  });

  it("preserves numeric-only IDs", () => {
    expect(getWidgetId("123456")).toBe("123456");
  });

  it("preserves mixed-case IDs", () => {
    expect(getWidgetId("AbC123")).toBe("AbC123");
  });

  it("renders nothing when the widget ID is empty", () => {
    const { container } = render(<GivebutterWidget widgetId="" backend="legacy" />);

    expect(container.querySelector("givebutter-widget")).toBeNull();
    expect(container.querySelector(".givebutter-widget-container")).toBeNull();
  });

  it("renders nothing when the sanitized widget ID would be empty", () => {
    const { container } = render(<GivebutterWidget widgetId={'"><'} backend="legacy" />);

    expect(container.querySelector("givebutter-widget")).toBeNull();
    expect(container.querySelector(".givebutter-widget-container")).toBeNull();
  });
});

describe("GivebutterWidget backend gate", () => {
  it("legacy: renders the widget and looks up the payment email", async () => {
    mockGetUser.mockResolvedValue({ data: { user: { id: "u1", email: "auth@example.com" } } });
    mockProfileMaybeSingle.mockResolvedValue({ data: { email: "profile@example.com" } });

    const { container } = render(<GivebutterWidget widgetId="abc123" backend="legacy" />);

    expect(container.querySelector("givebutter-widget")).not.toBeNull();
    expect(await screen.findByText("profile@example.com")).toBeInTheDocument();
  });

  it("playaos: throws PlayaosDeferredError and never reads legacy profiles", () => {
    mockGetUser.mockClear();
    mockProfileMaybeSingle.mockClear();
    const consoleError = vi.spyOn(console, "error").mockImplementation(() => undefined);

    expect(() => render(<GivebutterWidget widgetId="abc123" backend="playaos" />)).toThrow(PlayaosDeferredError);
    expect(mockGetUser).not.toHaveBeenCalled();
    expect(mockProfileMaybeSingle).not.toHaveBeenCalled();

    consoleError.mockRestore();
  });
});
