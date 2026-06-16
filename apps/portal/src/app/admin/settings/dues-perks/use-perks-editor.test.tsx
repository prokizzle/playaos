// @vitest-environment jsdom
import type { DuesPerk } from "@playa-os/portal-data/contracts/dues-perks";
import { act, renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { usePerksEditor } from "./use-perks-editor";

const initial: DuesPerk[] = [
  { label: "Showers", icon: "ShowerHead" },
  { label: "Power", icon: "Zap" },
];

describe("usePerksEditor", () => {
  it("add appends a default row", () => {
    const { result } = renderHook(() => usePerksEditor([], vi.fn()));
    act(() => result.current.add());
    expect(result.current.perks).toEqual([{ label: "", icon: "CircleCheck" }]);
  });

  it("updateAt patches the row at the index", () => {
    const { result } = renderHook(() => usePerksEditor(initial, vi.fn()));
    act(() => result.current.updateAt(0, { label: "Hot Showers" }));
    expect(result.current.perks[0]).toEqual({ label: "Hot Showers", icon: "ShowerHead" });
    expect(result.current.perks[1]).toEqual(initial[1]);
  });

  it("removeAt drops the row at the index", () => {
    const { result } = renderHook(() => usePerksEditor(initial, vi.fn()));
    act(() => result.current.removeAt(0));
    expect(result.current.perks).toEqual([initial[1]]);
  });

  it("move swaps adjacent rows and ignores out-of-bounds", () => {
    const { result } = renderHook(() => usePerksEditor(initial, vi.fn()));
    act(() => result.current.move(0, 1));
    expect(result.current.perks).toEqual([initial[1], initial[0]]);
    act(() => result.current.move(0, -1));
    expect(result.current.perks).toEqual([initial[1], initial[0]]);
  });

  it("each mutate resets saved to false", async () => {
    const saveAction = vi.fn().mockResolvedValue({ success: true });
    const { result } = renderHook(() => usePerksEditor(initial, saveAction));
    await act(async () => result.current.save());
    await waitFor(() => expect(result.current.saved).toBe(true));
    act(() => result.current.add());
    expect(result.current.saved).toBe(false);
  });

  it("save trims labels, calls saveAction, and sets saved on success", async () => {
    const saveAction = vi.fn().mockResolvedValue({ success: true });
    const { result } = renderHook(() => usePerksEditor([{ label: "  Showers  ", icon: "ShowerHead" }], saveAction));
    await act(async () => result.current.save());
    await waitFor(() => expect(result.current.saved).toBe(true));
    expect(saveAction).toHaveBeenCalledWith([{ label: "Showers", icon: "ShowerHead" }]);
    expect(result.current.error).toBeNull();
  });

  it("save sets error on failure", async () => {
    const saveAction = vi.fn().mockResolvedValue({ success: false, error: "nope" });
    const { result } = renderHook(() => usePerksEditor(initial, saveAction));
    await act(async () => result.current.save());
    await waitFor(() => expect(result.current.error).toBe("nope"));
    expect(result.current.saved).toBe(false);
  });
});
