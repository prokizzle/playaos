// @vitest-environment jsdom
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import type { DuesTier } from "@/lib/content";

import { useDuesTierSelection } from "./use-dues-tier-selection";

const BASE = "base" as DuesTier;
const STANDARD = "standard" as DuesTier;

describe("useDuesTierSelection", () => {
  it("starts at the initial tier with no error and an enabled picker", () => {
    const saveDuesTier = vi.fn().mockResolvedValue(undefined);
    const { result } = renderHook(() => useDuesTierSelection(BASE, saveDuesTier));

    expect(result.current.selectedTier).toBe(BASE);
    expect(result.current.saveError).toBeNull();
    expect(result.current.pickerDisabled).toBe(false);
  });

  it("optimistically selects the new tier during an in-flight save", async () => {
    let resolveSave: (v: undefined) => void = () => undefined;
    const saveDuesTier = vi.fn().mockReturnValue(new Promise<undefined>((res) => (resolveSave = res)));
    const { result } = renderHook(() => useDuesTierSelection(BASE, saveDuesTier));

    act(() => {
      result.current.handleSelect(STANDARD);
    });

    // While the save is in flight the optimistic selection holds and the picker locks.
    expect(result.current.selectedTier).toBe(STANDARD);
    expect(result.current.pickerDisabled).toBe(true);
    expect(result.current.saveError).toBeNull();
    expect(saveDuesTier).toHaveBeenCalledWith(STANDARD);

    await act(async () => {
      resolveSave(undefined);
    });
    await waitFor(() => expect(result.current.pickerDisabled).toBe(false));
    expect(result.current.saveError).toBeNull();
  });

  it("re-syncs to the server's truth (new initialTier) after a successful save", async () => {
    const saveDuesTier = vi.fn().mockResolvedValue(undefined);
    const { result, rerender } = renderHook(
      ({ tier }: { tier: DuesTier }) => useDuesTierSelection(tier, saveDuesTier),
      {
        initialProps: { tier: BASE },
      },
    );

    await act(async () => {
      result.current.handleSelect(STANDARD);
    });
    await waitFor(() => expect(result.current.pickerDisabled).toBe(false));

    // router.refresh() lands the new server truth as an updated initialTier prop.
    rerender({ tier: STANDARD });
    expect(result.current.selectedTier).toBe(STANDARD);
  });

  it("reverts the selection and surfaces the error when the save fails", async () => {
    const saveDuesTier = vi.fn().mockResolvedValue({ error: "nope" });
    const { result } = renderHook(() => useDuesTierSelection(BASE, saveDuesTier));

    await act(async () => {
      result.current.handleSelect(STANDARD);
    });

    await waitFor(() => expect(result.current.saveError).toBe("nope"));
    expect(result.current.selectedTier).toBe(BASE);
  });

  it("disables the picker while commitments are saving and clears any stale error", async () => {
    const saveDuesTier = vi.fn().mockResolvedValue({ error: "nope" });
    const { result } = renderHook(() => useDuesTierSelection(BASE, saveDuesTier));

    // Produce a stale save error first.
    await act(async () => {
      result.current.handleSelect(STANDARD);
    });
    await waitFor(() => expect(result.current.saveError).toBe("nope"));

    // Starting a commitments save locks the picker and clears the error.
    act(() => {
      result.current.handleCommitmentsSavingChange(true);
    });
    expect(result.current.pickerDisabled).toBe(true);
    expect(result.current.saveError).toBeNull();

    // Finishing the save re-enables the picker.
    act(() => {
      result.current.handleCommitmentsSavingChange(false);
    });
    expect(result.current.pickerDisabled).toBe(false);
  });
});
