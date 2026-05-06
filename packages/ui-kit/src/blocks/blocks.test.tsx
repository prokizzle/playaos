import { Canvas, EditModeProvider } from "@playaos/ui-default";
import { act, fireEvent, render } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  ctaBlock,
  ctaBlockDefaults,
  ctaBlockSchema,
  featureGridBlock,
  featureGridBlockDefaults,
  featureGridBlockSchema,
  heroBlock,
  heroBlockDefaults,
  heroBlockSchema,
} from "../index.js";
import { marketingRegistry } from "./registry.js";

// Schema/default sanity tests — every block's defaults must validate
// against its own schema. Caught when a future schema tightening leaves
// the defaults behind.
describe("block schemas + defaults", () => {
  it("heroBlockSchema accepts heroBlockDefaults", () => {
    expect(heroBlockSchema.safeParse(heroBlockDefaults).success).toBe(true);
  });

  it("featureGridBlockSchema accepts featureGridBlockDefaults", () => {
    expect(featureGridBlockSchema.safeParse(featureGridBlockDefaults).success).toBe(true);
  });

  it("ctaBlockSchema accepts ctaBlockDefaults", () => {
    expect(ctaBlockSchema.safeParse(ctaBlockDefaults).success).toBe(true);
  });
});

describe("marketingRegistry", () => {
  it("includes all three named block kinds", () => {
    expect(Object.keys(marketingRegistry).sort((a, b) => a.localeCompare(b))).toEqual(["cta", "featureGrid", "hero"]);
  });

  it("exposes the same BlockDef refs as the individually-exported blocks", () => {
    expect(marketingRegistry.hero).toBe(heroBlock);
    expect(marketingRegistry.featureGrid).toBe(featureGridBlock);
    expect(marketingRegistry.cta).toBe(ctaBlock);
  });
});

describe("HeroBlock render", () => {
  it("renders title + subtitle in live mode", () => {
    const { getByText } = render(
      <EditModeProvider
        initialBlocks={[
          { id: "h1", kind: "hero", props: { ...heroBlockDefaults, title: "Welcome home", subtitle: "Hello world" } },
        ]}
      >
        <Canvas registry={marketingRegistry} />
      </EditModeProvider>,
    );
    expect(getByText("Welcome home")).toBeInTheDocument();
    expect(getByText("Hello world")).toBeInTheDocument();
  });

  it("renders identical text in preview and live modes", () => {
    const blocks = [{ id: "h1", kind: "hero", props: { ...heroBlockDefaults, title: "Same title" } }];
    const live = render(
      <EditModeProvider initialMode="live" initialBlocks={blocks}>
        <Canvas registry={marketingRegistry} />
      </EditModeProvider>,
    );
    expect(live.getByText("Same title")).toBeInTheDocument();
    live.unmount();

    const preview = render(
      <EditModeProvider initialMode="preview" initialBlocks={blocks}>
        <Canvas registry={marketingRegistry} />
      </EditModeProvider>,
    );
    expect(preview.getByText("Same title")).toBeInTheDocument();
  });

  it("renders both CTAs as anchors when label/href are set", () => {
    const { getByText } = render(
      <EditModeProvider
        initialBlocks={[
          {
            id: "h1",
            kind: "hero",
            props: {
              ...heroBlockDefaults,
              primaryCta: { label: "Buy", href: "/buy" },
              secondaryCta: { label: "Learn", href: "/learn" },
            },
          },
        ]}
      >
        <Canvas registry={marketingRegistry} />
      </EditModeProvider>,
    );
    const buy = getByText("Buy") as HTMLAnchorElement;
    const learn = getByText("Learn") as HTMLAnchorElement;
    expect(buy.tagName).toBe("A");
    expect(buy.getAttribute("href")).toBe("/buy");
    expect(learn.tagName).toBe("A");
  });
});

describe("FeatureGridBlock", () => {
  beforeEach(() => {
    // Fake timers for the debounced onSave assertions below — sleeping
    // on real wall-clock time made these flaky in CI on previous PRs.
    vi.useFakeTimers({ shouldAdvanceTime: true });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("renders one Card per feature", () => {
    const { container } = render(
      <EditModeProvider initialBlocks={[{ id: "g1", kind: "featureGrid", props: featureGridBlockDefaults }]}>
        <Canvas registry={marketingRegistry} />
      </EditModeProvider>,
    );
    // The kit's Card renders an h2 for each title; defaults have 3 features.
    expect(container.querySelectorAll("h2").length).toBeGreaterThanOrEqual(3);
  });

  it("hides reorder/remove controls in live mode", () => {
    const { queryByLabelText } = render(
      <EditModeProvider
        initialMode="live"
        initialBlocks={[{ id: "g1", kind: "featureGrid", props: featureGridBlockDefaults }]}
      >
        <Canvas registry={marketingRegistry} />
      </EditModeProvider>,
    );
    expect(queryByLabelText(/Move feature 1 up/)).toBeNull();
    expect(queryByLabelText(/Remove feature 1/)).toBeNull();
  });

  it("shows add/move/remove controls in edit mode + add appends a new feature", async () => {
    const onSave = vi.fn();
    const { getByText, queryAllByLabelText } = render(
      <EditModeProvider
        initialMode="edit"
        initialBlocks={[{ id: "g1", kind: "featureGrid", props: featureGridBlockDefaults }]}
        onSave={onSave}
        saveDebounceMs={50}
      >
        <Canvas registry={marketingRegistry} />
      </EditModeProvider>,
    );
    expect(queryAllByLabelText(/Move feature 1 up/).length).toBe(1);
    expect(queryAllByLabelText(/Remove feature 1/).length).toBe(1);

    fireEvent.click(getByText(/Add feature/));
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80);
    });

    expect(onSave).toHaveBeenCalled();
    const saved = onSave.mock.calls[0]?.[0];
    expect(saved[0].props.features.length).toBe(featureGridBlockDefaults.features.length + 1);
  });

  it("move-up swaps adjacent features", async () => {
    const onSave = vi.fn();
    const { queryAllByLabelText } = render(
      <EditModeProvider
        initialMode="edit"
        initialBlocks={[{ id: "g1", kind: "featureGrid", props: featureGridBlockDefaults }]}
        onSave={onSave}
        saveDebounceMs={50}
      >
        <Canvas registry={marketingRegistry} />
      </EditModeProvider>,
    );
    // Move the SECOND feature up — should swap with first.
    const upButton = queryAllByLabelText(/Move feature 2 up/)[0];
    if (upButton) fireEvent.click(upButton);
    await act(async () => {
      await vi.advanceTimersByTimeAsync(80);
    });

    const saved = onSave.mock.calls.at(-1)?.[0];
    const titles = saved[0].props.features.map((f: { title: string }) => f.title);
    expect(titles[0]).toBe(featureGridBlockDefaults.features[1]!.title);
    expect(titles[1]).toBe(featureGridBlockDefaults.features[0]!.title);
  });

  it("move-up at index 0 is disabled (no-op click)", () => {
    const { queryAllByLabelText } = render(
      <EditModeProvider
        initialMode="edit"
        initialBlocks={[{ id: "g1", kind: "featureGrid", props: featureGridBlockDefaults }]}
      >
        <Canvas registry={marketingRegistry} />
      </EditModeProvider>,
    );
    const upButtons = queryAllByLabelText(/Move feature \d+ up/) as HTMLButtonElement[];
    expect(upButtons[0]?.disabled).toBe(true);
  });
});

describe("CTABlock", () => {
  it("renders headline + body in live mode", () => {
    const { getByText } = render(
      <EditModeProvider
        initialBlocks={[
          {
            id: "c1",
            kind: "cta",
            props: { headline: "Take action", body: "Now is the time", cta: { label: "Go", href: "/go" } },
          },
        ]}
      >
        <Canvas registry={marketingRegistry} />
      </EditModeProvider>,
    );
    expect(getByText("Take action")).toBeInTheDocument();
    expect(getByText("Now is the time")).toBeInTheDocument();
    const link = getByText("Go") as HTMLAnchorElement;
    expect(link.tagName).toBe("A");
    expect(link.getAttribute("href")).toBe("/go");
  });

  it("hides the CTA anchor when label is empty", () => {
    const { queryByRole, getByText } = render(
      <EditModeProvider
        initialBlocks={[{ id: "c1", kind: "cta", props: { headline: "No link", cta: { label: "", href: "/x" } } }]}
      >
        <Canvas registry={marketingRegistry} />
      </EditModeProvider>,
    );
    expect(getByText("No link")).toBeInTheDocument();
    expect(queryByRole("link")).toBeNull();
  });
});
