import { render, renderHook } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { usePlayaOSContext } from "./context";
import { PlayaOSProvider } from "./PlayaOSProvider";
import type { PlayaOSContextValue } from "./types";

describe("PlayaOSProvider", () => {
  it("renders its children", () => {
    const { getByText } = render(
      <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp">
        <p>hello sdk</p>
      </PlayaOSProvider>,
    );
    expect(getByText("hello sdk")).toBeInTheDocument();
  });

  it("usePlayaOSContext throws a helpful error outside the Provider", () => {
    // React will log the thrown render to console.error — silence it for
    // this expected-throw test so the suite output stays clean.
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() => renderHook(() => usePlayaOSContext())).toThrow(/PlayaOSProvider/);
    spy.mockRestore();
  });

  it("exposes client + organization + (default empty) appearance to descendants", () => {
    let captured: PlayaOSContextValue | undefined;
    function Probe() {
      captured = usePlayaOSContext();
      return null;
    }
    render(
      <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp">
        <Probe />
      </PlayaOSProvider>,
    );
    expect(captured?.client).toBeDefined();
    expect(captured?.organization).toBe("demo-camp");
    expect(captured?.appearance).toEqual({});
  });

  it("memoizes the client across re-renders when credentials are stable", () => {
    let captured: PlayaOSContextValue | undefined;
    function Probe() {
      captured = usePlayaOSContext();
      return null;
    }
    const tree = (
      <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp">
        <Probe />
      </PlayaOSProvider>
    );
    const { rerender } = render(tree);
    const first = captured?.client;
    rerender(tree);
    expect(captured?.client).toBe(first);
  });

  it("re-creates the client when apiKey changes", () => {
    let captured: PlayaOSContextValue | undefined;
    function Probe() {
      captured = usePlayaOSContext();
      return null;
    }
    const { rerender } = render(
      <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp">
        <Probe />
      </PlayaOSProvider>,
    );
    const first = captured?.client;
    rerender(
      <PlayaOSProvider apiKey="pk_test_xyz" organization="demo-camp">
        <Probe />
      </PlayaOSProvider>,
    );
    expect(captured?.client).not.toBe(first);
  });

  it("re-creates the client when baseUrl override changes (staging swap)", () => {
    let captured: PlayaOSContextValue | undefined;
    function Probe() {
      captured = usePlayaOSContext();
      return null;
    }
    const { rerender } = render(
      <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp">
        <Probe />
      </PlayaOSProvider>,
    );
    const first = captured?.client;
    rerender(
      <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp" baseUrl="https://staging.playaos.app">
        <Probe />
      </PlayaOSProvider>,
    );
    expect(captured?.client).not.toBe(first);
  });

  it("re-creates the client when organization changes (since base URL derives from it)", () => {
    let captured: PlayaOSContextValue | undefined;
    function Probe() {
      captured = usePlayaOSContext();
      return null;
    }
    const { rerender } = render(
      <PlayaOSProvider apiKey="pk_test_abc" organization="camp-a">
        <Probe />
      </PlayaOSProvider>,
    );
    const first = captured?.client;
    rerender(
      <PlayaOSProvider apiKey="pk_test_abc" organization="camp-b">
        <Probe />
      </PlayaOSProvider>,
    );
    expect(captured?.client).not.toBe(first);
  });

  it("rejects an invalid `organization` slug (URL-injection guard)", () => {
    // Characters like `/`, `@`, `:`, or whitespace would otherwise
    // interpolate into the host and route requests to the wrong domain.
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    expect(() =>
      render(
        <PlayaOSProvider apiKey="pk_test_abc" organization="evil.com/path">
          <p>blocked</p>
        </PlayaOSProvider>,
      ),
    ).toThrow(/Invalid `organization` value/);
    spy.mockRestore();
  });

  it("accepts an arbitrary `baseUrl` override even when organization is non-slug-shaped", () => {
    // If the consumer passes baseUrl explicitly we trust it and skip the
    // slug check — the override is the escape hatch for staging/self-hosted.
    expect(() =>
      render(
        <PlayaOSProvider apiKey="pk_test_abc" organization="anything goes" baseUrl="https://staging.playaos.app">
          <p>ok</p>
        </PlayaOSProvider>,
      ),
    ).not.toThrow();
  });

  it("applies appearance.variables as CSS custom properties on a display:contents wrapper", () => {
    // The wrapper hosts the CSS variables but is layout-invisible
    // (display: contents) so it doesn't perturb consumer flex/grid trees.
    const { container } = render(
      <PlayaOSProvider
        apiKey="pk_test_abc"
        organization="demo-camp"
        appearance={{ variables: { colorPrimary: "#ff0066", borderRadiusSm: "4px" } }}
      >
        <p>hello</p>
      </PlayaOSProvider>,
    );
    const wrapper = container.firstChild as HTMLElement;
    expect(wrapper).toBeInstanceOf(HTMLDivElement);
    expect(wrapper.style.display).toBe("contents");
    expect(wrapper.style.getPropertyValue("--playaos-color-primary")).toBe("#ff0066");
    expect(wrapper.style.getPropertyValue("--playaos-border-radius-sm")).toBe("4px");
  });

  it("does NOT emit a wrapper element when no CSS variables are passed (no DOM noise / no invalid nesting)", () => {
    // Without variables there's nothing for a wrapper to host. Skipping
    // it eliminates an entire class of bugs — most importantly, an
    // unconditional `<div>` is invalid HTML inside `<table>`/`<tbody>`/`<tr>`
    // contexts. Common case: no theming → no DOM impact at all.
    const { container } = render(
      <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp">
        <p data-testid="leaf">hello</p>
      </PlayaOSProvider>,
    );
    const firstChild = container.firstChild as HTMLElement;
    // The Provider's child renders directly under the test container —
    // no intermediate `<div>` wrapper.
    expect(firstChild.tagName).toBe("P");
    expect(firstChild.dataset.testid).toBe("leaf");
  });

  it("does NOT emit a wrapper when appearance is passed but variables is empty/absent", () => {
    // elements-only appearance shouldn't trigger the wrapper either —
    // slot classes don't need a DOM host (consumers apply them directly).
    const { container } = render(
      <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp" appearance={{ elements: { card: "rounded-2xl" } }}>
        <p>hello</p>
      </PlayaOSProvider>,
    );
    expect((container.firstChild as HTMLElement).tagName).toBe("P");
  });

  it("forwards a non-empty appearance through to the context value", () => {
    let captured: PlayaOSContextValue | undefined;
    function Probe() {
      captured = usePlayaOSContext();
      return null;
    }
    const appearance = { elements: { card: "rounded-2xl" }, variables: { colorPrimary: "#ff0066" } };
    render(
      <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp" appearance={appearance}>
        <Probe />
      </PlayaOSProvider>,
    );
    expect(captured?.appearance).toBe(appearance);
  });

  it("exposes clientId, orgId, and authBaseUrl to descendants when passed", () => {
    let captured: PlayaOSContextValue | undefined;
    function Probe() {
      captured = usePlayaOSContext();
      return null;
    }
    render(
      <PlayaOSProvider
        apiKey="pk_test_abc"
        organization="demo-camp"
        clientId="client_123"
        orgId="org_456"
        authBaseUrl="https://auth.example.com"
      >
        <Probe />
      </PlayaOSProvider>,
    );
    expect(captured?.clientId).toBe("client_123");
    expect(captured?.orgId).toBe("org_456");
    expect(captured?.authBaseUrl).toBe("https://auth.example.com");
  });

  it("defaults authBaseUrl to https://auth.playaos.app when omitted", () => {
    let captured: PlayaOSContextValue | undefined;
    function Probe() {
      captured = usePlayaOSContext();
      return null;
    }
    render(
      <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp">
        <Probe />
      </PlayaOSProvider>,
    );
    expect(captured?.authBaseUrl).toBe("https://auth.playaos.app");
    expect(captured?.clientId).toBeUndefined();
    expect(captured?.orgId).toBeUndefined();
  });

  it("strips a trailing slash from authBaseUrl", () => {
    let captured: PlayaOSContextValue | undefined;
    function Probe() {
      captured = usePlayaOSContext();
      return null;
    }
    render(
      <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp" authBaseUrl="https://auth.example.com/">
        <Probe />
      </PlayaOSProvider>,
    );
    expect(captured?.authBaseUrl).toBe("https://auth.example.com");
  });
});
