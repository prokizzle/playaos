import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { Result } from "@/lib/errors/result";

import type { PasswordGateActions } from "./password-gate";
import { PasswordGate } from "./password-gate";

const mockRefresh = vi.fn();

// Mock next/navigation
vi.mock("next/navigation", () => ({
  useRouter: () => ({ refresh: mockRefresh }),
}));

function makeActions(overrides?: {
  setPassword?: (password: string) => Promise<Result<void>>;
  skip?: () => Promise<Result<void>>;
}) {
  return {
    setPassword: vi.fn<PasswordGateActions["setPassword"]>().mockResolvedValue({ success: true, data: undefined }),
    skip: vi.fn<PasswordGateActions["skip"]>().mockResolvedValue({ success: true, data: undefined }),
    ...overrides,
  };
}

describe("PasswordGate", () => {
  beforeEach(() => mockRefresh.mockClear());

  it("renders heading and both inputs", () => {
    render(<PasswordGate actions={makeActions()} />);

    expect(screen.getByRole("heading", { name: /set a password/i })).toBeDefined();
    expect(screen.getByLabelText(/^password$/i)).toBeDefined();
    expect(screen.getByLabelText(/confirm password/i)).toBeDefined();
  });

  it("shows error when passwords don't match", async () => {
    render(<PasswordGate actions={makeActions()} />);

    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: "password123" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "differentpass" } });
    fireEvent.click(screen.getByRole("button", { name: /set password/i }));

    await waitFor(() => {
      expect(screen.getByText(/passwords do not match/i)).toBeDefined();
    });
  });

  it("shows error when password is too short", async () => {
    render(<PasswordGate actions={makeActions()} />);

    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: "short" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "short" } });
    fireEvent.click(screen.getByRole("button", { name: /set password/i }));

    await waitFor(() => {
      expect(screen.getByText(/at least 8 characters/i)).toBeDefined();
    });
  });

  it("calls actions.setPassword with the password value on valid submit", async () => {
    const actions = makeActions();
    render(<PasswordGate actions={actions} />);

    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: "validpass123" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "validpass123" } });
    fireEvent.click(screen.getByRole("button", { name: /set password/i }));

    await waitFor(() => {
      expect(actions.setPassword).toHaveBeenCalledWith("validpass123");
      expect(mockRefresh).toHaveBeenCalledOnce();
    });
  });

  it("calls actions.skip when skip is clicked", async () => {
    const actions = makeActions();
    render(<PasswordGate actions={actions} />);

    fireEvent.click(screen.getByRole("button", { name: /skip for now/i }));

    await waitFor(() => {
      expect(actions.skip).toHaveBeenCalled();
      expect(mockRefresh).toHaveBeenCalledOnce();
    });
  });

  it("shows loading state while submitting", async () => {
    let resolve!: (value: Result<void>) => void;
    const pendingPromise = new Promise<Result<void>>((r) => {
      resolve = r;
    });
    const actions = makeActions({ setPassword: vi.fn().mockReturnValue(pendingPromise) });
    render(<PasswordGate actions={actions} />);

    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: "validpass123" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "validpass123" } });
    fireEvent.click(screen.getByRole("button", { name: /set password/i }));

    // After submitting, the skip button should be disabled while loading
    await waitFor(() => {
      expect(screen.getByRole("button", { name: /skip for now/i })).toHaveProperty("disabled", true);
    });

    resolve({ success: true, data: undefined });
  });

  it("shows server error returned from action", async () => {
    const actions = makeActions({
      setPassword: vi
        .fn()
        .mockResolvedValue({ success: false, error: "Server failed to set password", code: "UNKNOWN" }),
    });
    render(<PasswordGate actions={actions} />);

    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: "validpass123" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "validpass123" } });
    fireEvent.click(screen.getByRole("button", { name: /set password/i }));

    await waitFor(() => {
      expect(screen.getByText(/server failed to set password/i)).toBeDefined();
    });
  });

  it("shows fallback error message when skip fails without error string", async () => {
    const actions = makeActions({
      skip: vi.fn().mockResolvedValue({ success: false, error: null, code: "UNKNOWN" }),
    });
    render(<PasswordGate actions={actions} />);

    fireEvent.click(screen.getByRole("button", { name: /skip for now/i }));

    await waitFor(() => {
      expect(screen.getByText(/something went wrong/i)).toBeDefined();
    });
  });

  it("shows fallback error message when setPassword fails without error string", async () => {
    const actions = makeActions({
      setPassword: vi.fn().mockResolvedValue({ success: false, error: null, code: "UNKNOWN" }),
    });
    render(<PasswordGate actions={actions} />);

    fireEvent.change(screen.getByLabelText(/^password$/i), { target: { value: "validpass123" } });
    fireEvent.change(screen.getByLabelText(/confirm password/i), { target: { value: "validpass123" } });
    fireEvent.click(screen.getByRole("button", { name: /set password/i }));

    await waitFor(() => {
      expect(screen.getByText(/something went wrong/i)).toBeDefined();
    });
  });
});

it("uses PlayaOS account settings instead of collecting credentials on the OAuth client", async () => {
  const actions = makeActions();
  render(
    <PasswordGate actions={actions} accountSettingsUrl="https://wafflecamp.playaos.app/member/settings/account" />,
  );
  expect(screen.queryByLabelText(/^password$/i)).toBeNull();
  expect(screen.getByRole("link", { name: /account settings/i }).getAttribute("href")).toBe(
    "https://wafflecamp.playaos.app/member/settings/account",
  );
  fireEvent.click(screen.getByRole("button", { name: /continue/i }));
  await waitFor(() => expect(actions.skip).toHaveBeenCalledOnce());
  expect(actions.setPassword).not.toHaveBeenCalled();
});
