import { render } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { type Block, type BlockRegistry, defineBlock, defineRegistry } from "./block-registry";
import { Canvas } from "./Canvas";
import { EditModeProvider } from "./EditModeProvider";

const heroBlock = defineBlock<{ title: string }>({
  label: "Hero",
  render: ({ props }) => <h1 data-testid="hero">{props.title}</h1>,
  defaults: { title: "" },
});

const ctaBlock = defineBlock<{ href: string }>({
  label: "CTA",
  render: ({ id, props }) => (
    <a data-testid="cta" data-block-id={id} href={props.href}>
      Click
    </a>
  ),
  defaults: { href: "" },
});

const registry: BlockRegistry = defineRegistry({ hero: heroBlock, cta: ctaBlock });

afterEach(() => {
  vi.restoreAllMocks();
});

describe("Canvas", () => {
  it("renders an empty fragment when blocks is empty", () => {
    const { container } = render(<Canvas blocks={[]} registry={registry} />);
    expect(container.innerHTML).toBe("");
  });

  it("renders blocks in order", () => {
    const blocks: ReadonlyArray<Block> = [
      { id: "b1", kind: "hero", props: { title: "First" } },
      { id: "b2", kind: "cta", props: { href: "/go" } },
      { id: "b3", kind: "hero", props: { title: "Third" } },
    ];
    const { getAllByTestId } = render(<Canvas blocks={blocks} registry={registry} />);
    const heroes = getAllByTestId("hero");
    expect(heroes.map((h) => h.textContent)).toEqual(["First", "Third"]);
  });

  it("uses block.id as the React key (stable across reorders)", () => {
    const blocks: ReadonlyArray<Block> = [
      { id: "b1", kind: "hero", props: { title: "A" } },
      { id: "b2", kind: "hero", props: { title: "B" } },
    ];
    const { rerender, getAllByTestId } = render(<Canvas blocks={blocks} registry={registry} />);
    expect(getAllByTestId("hero").map((h) => h.textContent)).toEqual(["A", "B"]);

    // Reverse — the same id values should map to the new positions.
    const reversed = [...blocks].reverse();
    rerender(<Canvas blocks={reversed} registry={registry} />);
    expect(getAllByTestId("hero").map((h) => h.textContent)).toEqual(["B", "A"]);
  });

  it("soft-fails on unknown kind: warns and skips, never throws", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const blocks: ReadonlyArray<Block> = [
      { id: "b1", kind: "hero", props: { title: "Real" } },
      { id: "b2", kind: "phantom", props: {} },
    ];
    expect(() => render(<Canvas blocks={blocks} registry={registry} />)).not.toThrow();
    expect(warnSpy).toHaveBeenCalledOnce();
    expect(warnSpy.mock.calls[0]?.[0]).toMatch(/Unknown block kind "phantom"/);
  });

  it("dedupes unknown-kind warnings by kind in a single render pass", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const blocks: ReadonlyArray<Block> = [
      { id: "b1", kind: "phantom", props: {} },
      { id: "b2", kind: "phantom", props: {} },
      { id: "b3", kind: "phantom", props: {} },
      { id: "b4", kind: "ghost", props: {} },
    ];
    render(<Canvas blocks={blocks} registry={registry} />);
    // 3 phantoms + 1 ghost → 2 unique kinds → 2 warns
    expect(warnSpy).toHaveBeenCalledTimes(2);
  });

  it("routes unknown kinds to onUnknownKind instead of console when provided", () => {
    const warnSpy = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const onUnknownKind = vi.fn();
    const blocks: ReadonlyArray<Block> = [{ id: "b1", kind: "phantom", props: {} }];
    render(<Canvas blocks={blocks} registry={registry} onUnknownKind={onUnknownKind} />);
    expect(onUnknownKind).toHaveBeenCalledWith("phantom", "b1");
    // Console fallback is NOT used when caller provides their own handler.
    expect(warnSpy).not.toHaveBeenCalled();
  });

  it("reads blocks from EditModeProvider when wrapped (provider wins over prop)", () => {
    const providerBlocks: ReadonlyArray<Block> = [{ id: "p1", kind: "hero", props: { title: "From Provider" } }];
    const propBlocks: ReadonlyArray<Block> = [{ id: "x1", kind: "hero", props: { title: "From Prop" } }];
    const { getByText, queryByText } = render(
      <EditModeProvider initialBlocks={providerBlocks}>
        <Canvas registry={registry} blocks={propBlocks} />
      </EditModeProvider>,
    );
    // Provider's blocks render; the prop is ignored when both are present.
    expect(getByText("From Provider")).toBeInTheDocument();
    expect(queryByText("From Prop")).toBeNull();
  });
});
