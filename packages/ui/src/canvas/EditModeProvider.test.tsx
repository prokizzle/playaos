import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { Block } from "./block-registry";
import { Editable } from "./Editable";
import { EditModeProvider, useEditMode } from "./EditModeProvider";

const initialBlocks: ReadonlyArray<Block> = [
  { id: "b1", kind: "hero", props: { title: "Hello", nested: { deep: "value" } } },
];

beforeEach(() => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("EditModeProvider", () => {
  it("exposes mode and blocks via useEditMode()", () => {
    let captured: { mode: string; blocksLen: number } | null = null;
    function Probe() {
      const ctx = useEditMode();
      captured = { mode: ctx.mode, blocksLen: ctx.blocks.length };
      return null;
    }
    render(
      <EditModeProvider initialMode="edit" initialBlocks={initialBlocks}>
        <Probe />
      </EditModeProvider>,
    );
    expect(captured).toEqual({ mode: "edit", blocksLen: 1 });
  });

  it("dispatch updates a top-level prop in edit mode", () => {
    const onSave = vi.fn();
    const { getByLabelText } = render(
      <EditModeProvider initialMode="edit" initialBlocks={initialBlocks} onSave={onSave}>
        <Editable kind="text" blockId="b1" path={["title"]} value="Hello" />
      </EditModeProvider>,
    );

    const input = getByLabelText("Edit text") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "Updated" } });

    // Debounce window has elapsed → onSave fires with the patched state.
    act(() => {
      vi.advanceTimersByTime(700);
    });
    expect(onSave).toHaveBeenCalledOnce();
    const saved = onSave.mock.calls[0]?.[0] as ReadonlyArray<Block>;
    // Second arg is an AbortSignal — verify the new contract.
    expect(onSave.mock.calls[0]?.[1]).toBeInstanceOf(AbortSignal);
    expect(saved[0]?.props).toMatchObject({ title: "Updated" });
  });

  it("dispatch updates a nested prop via path segments", () => {
    const onSave = vi.fn();
    function NestedProbe() {
      const ctx = useEditMode();
      return (
        <button
          type="button"
          onClick={() =>
            ctx.dispatch({
              blockId: "b1",
              path: ["nested", "deep"],
              op: "set",
              value: "patched",
            })
          }
        >
          Patch
        </button>
      );
    }
    const { getByText } = render(
      <EditModeProvider initialMode="edit" initialBlocks={initialBlocks} onSave={onSave}>
        <NestedProbe />
      </EditModeProvider>,
    );

    fireEvent.click(getByText("Patch"));
    act(() => {
      vi.advanceTimersByTime(700);
    });

    const saved = onSave.mock.calls[0]?.[0] as ReadonlyArray<Block>;
    // Second arg is an AbortSignal — verify the new contract.
    expect(onSave.mock.calls[0]?.[1]).toBeInstanceOf(AbortSignal);
    expect((saved[0]?.props as { nested: { deep: string } })?.nested.deep).toBe("patched");
    // Sibling keys preserved.
    expect((saved[0]?.props as { title: string })?.title).toBe("Hello");
  });

  it("coalesces multiple rapid dispatches into one debounced onSave", () => {
    const onSave = vi.fn();
    function MultiProbe() {
      const ctx = useEditMode();
      return (
        <button
          type="button"
          onClick={() => {
            ctx.dispatch({ blockId: "b1", path: ["title"], op: "set", value: "A" });
            ctx.dispatch({ blockId: "b1", path: ["title"], op: "set", value: "B" });
            ctx.dispatch({ blockId: "b1", path: ["title"], op: "set", value: "C" });
          }}
        >
          Burst
        </button>
      );
    }
    const { getByText } = render(
      <EditModeProvider initialMode="edit" initialBlocks={initialBlocks} onSave={onSave} saveDebounceMs={300}>
        <MultiProbe />
      </EditModeProvider>,
    );

    fireEvent.click(getByText("Burst"));
    act(() => {
      vi.advanceTimersByTime(400);
    });

    expect(onSave).toHaveBeenCalledOnce();
    const saved = onSave.mock.calls[0]?.[0] as ReadonlyArray<Block>;
    // Second arg is an AbortSignal — verify the new contract.
    expect(onSave.mock.calls[0]?.[1]).toBeInstanceOf(AbortSignal);
    expect((saved[0]?.props as { title: string })?.title).toBe("C");
  });

  it("aborts the previous save's signal when a newer dispatch lands", () => {
    const signals: AbortSignal[] = [];
    const onSave = vi.fn((_blocks, signal: AbortSignal) => {
      signals.push(signal);
    });
    let editCounter = 0;
    function MultiProbe() {
      const ctx = useEditMode();
      return (
        <button
          type="button"
          onClick={() => {
            editCounter += 1;
            ctx.dispatch({ blockId: "b1", path: ["title"], op: "set", value: `edit-${editCounter}` });
          }}
        >
          Edit
        </button>
      );
    }
    const { getByText } = render(
      <EditModeProvider initialMode="edit" initialBlocks={initialBlocks} onSave={onSave} saveDebounceMs={300}>
        <MultiProbe />
      </EditModeProvider>,
    );

    // First edit + advance past debounce → first save fires
    fireEvent.click(getByText("Edit"));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(onSave).toHaveBeenCalledOnce();
    expect(signals[0]?.aborted).toBe(false);

    // Second edit + advance → second save fires; first signal aborted
    fireEvent.click(getByText("Edit"));
    act(() => {
      vi.advanceTimersByTime(400);
    });
    expect(onSave).toHaveBeenCalledTimes(2);
    expect(signals[0]?.aborted).toBe(true);
    expect(signals[1]?.aborted).toBe(false);
  });

  it("does not fire onSave on initial mount (no pre-edit save)", () => {
    const onSave = vi.fn();
    render(
      <EditModeProvider initialMode="edit" initialBlocks={initialBlocks} onSave={onSave}>
        <span />
      </EditModeProvider>,
    );
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onSave).not.toHaveBeenCalled();
  });

  it("dispatch with the same value is a no-op (does not fire onSave)", () => {
    const onSave = vi.fn();
    function SamePatchProbe() {
      const ctx = useEditMode();
      return (
        <button
          type="button"
          onClick={() =>
            // initialBlocks[0].props.title === "Hello"; dispatch the same value.
            ctx.dispatch({ blockId: "b1", path: ["title"], op: "set", value: "Hello" })
          }
        >
          SetSame
        </button>
      );
    }
    const { getByText } = render(
      <EditModeProvider initialMode="edit" initialBlocks={initialBlocks} onSave={onSave}>
        <SamePatchProbe />
      </EditModeProvider>,
    );

    fireEvent.click(getByText("SetSame"));
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    // Same-value patch must not allocate new state → no debounce trigger → no save.
    expect(onSave).not.toHaveBeenCalled();
  });

  it("dispatch is a no-op when patch.blockId targets a missing block", () => {
    const onSave = vi.fn();
    function StalePatchProbe() {
      const ctx = useEditMode();
      return (
        <button
          type="button"
          onClick={() => ctx.dispatch({ blockId: "deleted-block-id", path: ["title"], op: "set", value: "ghost" })}
        >
          Stale
        </button>
      );
    }
    const { getByText } = render(
      <EditModeProvider initialMode="edit" initialBlocks={initialBlocks} onSave={onSave}>
        <StalePatchProbe />
      </EditModeProvider>,
    );

    fireEvent.click(getByText("Stale"));
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    // Stale patch shouldn't trigger a save — state didn't change.
    expect(onSave).not.toHaveBeenCalled();
  });

  it("renders without initialBlocks (defaults to empty array)", () => {
    let capturedBlocks: number | null = null;
    function Probe() {
      capturedBlocks = useEditMode().blocks.length;
      return null;
    }
    render(
      <EditModeProvider initialMode="edit">
        <Probe />
      </EditModeProvider>,
    );
    expect(capturedBlocks).toBe(0);
  });

  it("dispatch is a no-op in live mode", () => {
    const onSave = vi.fn();
    function LiveProbe() {
      const ctx = useEditMode();
      return (
        <button
          type="button"
          onClick={() => ctx.dispatch({ blockId: "b1", path: ["title"], op: "set", value: "should not stick" })}
        >
          Try
        </button>
      );
    }
    const { getByText } = render(
      <EditModeProvider initialMode="live" initialBlocks={initialBlocks} onSave={onSave}>
        <LiveProbe />
      </EditModeProvider>,
    );

    fireEvent.click(getByText("Try"));
    act(() => {
      vi.advanceTimersByTime(2000);
    });
    expect(onSave).not.toHaveBeenCalled();
  });
});
