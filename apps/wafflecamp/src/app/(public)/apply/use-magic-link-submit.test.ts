import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, type Mock, vi } from "vitest";

import { type MagicLinkActions, useMagicLinkSubmit } from "./use-magic-link-submit";

const submitInput = { email: "j@x", firstName: "Jane", lastName: "Doe", marketingOptIn: false };

let mockSendMagicLink: Mock<MagicLinkActions["sendMagicLink"]>;
let actions: MagicLinkActions;

describe("useMagicLinkSubmit", () => {
  beforeEach(() => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    mockSendMagicLink = vi.fn<MagicLinkActions["sendMagicLink"]>();
    actions = { sendMagicLink: mockSendMagicLink };
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
  });
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it("forwards captchaToken to the action and marks sent on success", async () => {
    mockSendMagicLink.mockResolvedValue({ success: true });
    const { result } = renderHook(() => useMagicLinkSubmit(actions));

    act(() => result.current.setCaptchaToken("token-1"));
    await act(async () => {
      await result.current.submit(submitInput);
    });

    expect(mockSendMagicLink).toHaveBeenCalledWith("j@x", false, "Jane", "Doe", "token-1");
    expect(result.current.sent).toBe(true);
    expect(result.current.error).toBeNull();
  });

  it("starts a 15s cooldown after a successful send (matching per-IP sign_in_sign_ups rate)", async () => {
    mockSendMagicLink.mockResolvedValue({ success: true });
    const { result } = renderHook(() => useMagicLinkSubmit(actions));

    await act(async () => {
      await result.current.submit(submitInput);
    });

    expect(result.current.secondsUntilRetry).toBe(15);
    // Tick past half the cooldown
    await act(async () => {
      vi.advanceTimersByTime(7_500);
    });
    expect(result.current.secondsUntilRetry).toBeLessThanOrEqual(8);
    expect(result.current.secondsUntilRetry).toBeGreaterThanOrEqual(7);
  });

  it("starts the cooldown from submit time when the page has been open for a while", async () => {
    mockSendMagicLink.mockResolvedValue({ success: true });
    const { result } = renderHook(() => useMagicLinkSubmit(actions));

    await act(async () => {
      vi.advanceTimersByTime(5 * 60 * 1000);
      await result.current.submit(submitInput);
    });

    expect(result.current.secondsUntilRetry).toBe(15);
  });

  it("starts the cooldown when the action returns errorCode=rate_limited", async () => {
    mockSendMagicLink.mockResolvedValue({
      error: "Too many magic link requests. Please wait about a minute, then try again.",
      errorCode: "rate_limited",
    });
    const { result } = renderHook(() => useMagicLinkSubmit(actions));

    await act(async () => {
      await result.current.submit(submitInput);
    });

    expect(result.current.error).toBe("Please wait 15 seconds before requesting another sign-in link.");
    expect(result.current.sent).toBe(false);
    expect(result.current.secondsUntilRetry).toBe(15);
  });

  it("starts a cooldown when the action returns errorCode=email_undeliverable", async () => {
    mockSendMagicLink.mockResolvedValue({
      error: "That email address couldn't receive the link. Try a different address.",
      errorCode: "email_undeliverable",
    });
    const { result } = renderHook(() => useMagicLinkSubmit(actions));

    await act(async () => {
      await result.current.submit(submitInput);
    });

    expect(result.current.error).toMatch(/couldn't receive/i);
    expect(result.current.sent).toBe(false);
    expect(result.current.secondsUntilRetry).toBe(15);
  });

  it("clears captchaToken when the action returns errorCode=captcha_required", async () => {
    mockSendMagicLink.mockResolvedValue({
      error: "Please complete the verification challenge.",
      errorCode: "captcha_required",
    });
    const { result } = renderHook(() => useMagicLinkSubmit(actions));

    act(() => result.current.setCaptchaToken("stale-token"));
    await act(async () => {
      await result.current.submit(submitInput);
    });

    expect(result.current.captchaToken).toBeUndefined();
    // No cooldown for captcha errors — user just needs to solve again.
    expect(result.current.secondsUntilRetry).toBe(0);
  });

  it("bumps captchaResetKey on captcha_required so the Turnstile widget remounts", async () => {
    mockSendMagicLink.mockResolvedValue({
      error: "Please complete the verification challenge.",
      errorCode: "captcha_required",
    });
    const { result } = renderHook(() => useMagicLinkSubmit(actions));

    const initialKey = result.current.captchaResetKey;
    await act(async () => {
      await result.current.submit(submitInput);
    });

    expect(result.current.captchaResetKey).toBe(initialKey + 1);
  });

  it("does not bump captchaResetKey for non-captcha errors", async () => {
    mockSendMagicLink.mockResolvedValue({
      error: "Failed to send magic link.",
      errorCode: "unknown",
    });
    const { result } = renderHook(() => useMagicLinkSubmit(actions));

    const initialKey = result.current.captchaResetKey;
    await act(async () => {
      await result.current.submit(submitInput);
    });

    expect(result.current.captchaResetKey).toBe(initialKey);
  });

  it("overrides the error message when captcha is required but Turnstile env is unset", async () => {
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    mockSendMagicLink.mockResolvedValue({
      error: "Please complete the verification challenge.",
      errorCode: "captcha_required",
    });
    const { result } = renderHook(() => useMagicLinkSubmit(actions));

    await act(async () => {
      await result.current.submit(submitInput);
    });

    // Generic captcha "please solve" message would deadlock the user (no widget
    // to solve). Hook should override with a config-error message.
    expect(result.current.error).toMatch(/isn't configured/i);
    expect(result.current.error).toMatch(/contact support/i);
  });

  it("does not start a cooldown for generic unknown errors", async () => {
    mockSendMagicLink.mockResolvedValue({ error: "Failed to send magic link.", errorCode: "unknown" });
    const { result } = renderHook(() => useMagicLinkSubmit(actions));

    await act(async () => {
      await result.current.submit(submitInput);
    });

    expect(result.current.secondsUntilRetry).toBe(0);
  });

  it("reset is a no-op while the cooldown is active", async () => {
    mockSendMagicLink.mockResolvedValue({ success: true });
    const { result } = renderHook(() => useMagicLinkSubmit(actions));

    await act(async () => {
      await result.current.submit(submitInput);
    });
    expect(result.current.sent).toBe(true);
    expect(result.current.secondsUntilRetry).toBe(15);

    act(() => result.current.reset());

    // Still sent, still cooling down — reset bailed.
    expect(result.current.sent).toBe(true);
  });

  it("reset clears state once the cooldown expires", async () => {
    mockSendMagicLink.mockResolvedValue({ success: true });
    const { result } = renderHook(() => useMagicLinkSubmit(actions));

    await act(async () => {
      await result.current.submit(submitInput);
    });
    await act(async () => {
      vi.advanceTimersByTime(16_000);
    });
    await waitFor(() => expect(result.current.secondsUntilRetry).toBe(0));

    act(() => result.current.reset());

    expect(result.current.sent).toBe(false);
    expect(result.current.error).toBeNull();
  });

  it("reflects NEXT_PUBLIC_TURNSTILE_SITE_KEY in captchaRequired", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "test-key";
    const { result } = renderHook(() => useMagicLinkSubmit(actions));
    expect(result.current.captchaRequired).toBe(true);
  });

  it("captchaRequired is false when the env key is absent (dev/local)", () => {
    delete process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY;
    const { result } = renderHook(() => useMagicLinkSubmit(actions));
    expect(result.current.captchaRequired).toBe(false);
  });

  it("clearCaptchaToken is a stable reference across renders (avoids Turnstile widget churn)", () => {
    mockSendMagicLink.mockResolvedValue({ success: true });
    const { result, rerender } = renderHook(() => useMagicLinkSubmit(actions));
    const first = result.current.clearCaptchaToken;
    rerender();
    expect(result.current.clearCaptchaToken).toBe(first);
  });

  it("clearCaptchaToken sets captchaToken back to undefined", () => {
    const { result } = renderHook(() => useMagicLinkSubmit(actions));
    act(() => result.current.setCaptchaToken("token-x"));
    expect(result.current.captchaToken).toBe("token-x");

    act(() => result.current.clearCaptchaToken());
    expect(result.current.captchaToken).toBeUndefined();
  });
});
