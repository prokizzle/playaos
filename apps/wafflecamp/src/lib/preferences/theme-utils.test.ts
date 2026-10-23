import { afterEach, describe, expect, it, vi } from "vitest";

import { applyThemeMode, applyThemePreset, resolveThemeMode, subscribeToSystemTheme } from "./theme-utils";

// ---------------------------------------------------------------------------
// helpers
// ---------------------------------------------------------------------------

function mockMatchMedia(matches: boolean) {
  const listeners: Array<(e: MediaQueryListEvent) => void> = [];
  const mql = {
    matches,
    addEventListener: vi.fn((_: string, cb: (e: MediaQueryListEvent) => void) => listeners.push(cb)),
    removeEventListener: vi.fn((_: string, cb: (e: MediaQueryListEvent) => void) => {
      const idx = listeners.indexOf(cb);
      if (idx !== -1) listeners.splice(idx, 1);
    }),
    dispatchChange: (matches: boolean) => {
      for (const cb of listeners) cb({ matches } as MediaQueryListEvent);
    },
  };
  Object.defineProperty(window, "matchMedia", { writable: true, value: vi.fn(() => mql) });
  return mql;
}

afterEach(() => {
  // reset matchMedia to undefined between tests
  Object.defineProperty(window, "matchMedia", { writable: true, value: undefined });
  document.documentElement.removeAttribute("data-theme-mode");
  document.documentElement.removeAttribute("data-theme-preset");
  document.documentElement.classList.remove("dark");
  document.documentElement.style.colorScheme = "";
});

// ---------------------------------------------------------------------------
// resolveThemeMode
// ---------------------------------------------------------------------------

describe("resolveThemeMode", () => {
  it("returns 'dark' when mode is 'dark'", () => {
    expect(resolveThemeMode("dark")).toBe("dark");
  });

  it("returns 'light' when mode is 'light'", () => {
    expect(resolveThemeMode("light")).toBe("light");
  });

  it("returns 'dark' for system when matchMedia prefers dark", () => {
    mockMatchMedia(true);
    expect(resolveThemeMode("system")).toBe("dark");
  });

  it("returns 'light' for system when matchMedia does not prefer dark", () => {
    mockMatchMedia(false);
    expect(resolveThemeMode("system")).toBe("light");
  });

  it("returns 'light' for system when matchMedia is unavailable", () => {
    // matchMedia is undefined (jsdom default) — optional chaining returns undefined → falsy
    expect(resolveThemeMode("system")).toBe("light");
  });
});

// ---------------------------------------------------------------------------
// applyThemeMode
// ---------------------------------------------------------------------------

describe("applyThemeMode", () => {
  it("sets data-theme-mode attribute on documentElement", () => {
    mockMatchMedia(false);
    applyThemeMode("dark");
    expect(document.documentElement.getAttribute("data-theme-mode")).toBe("dark");
  });

  it("adds 'dark' class when mode resolves to dark", () => {
    mockMatchMedia(false);
    applyThemeMode("dark");
    expect(document.documentElement.classList.contains("dark")).toBe(true);
  });

  it("removes 'dark' class when mode resolves to light", () => {
    document.documentElement.classList.add("dark");
    mockMatchMedia(false);
    applyThemeMode("light");
    expect(document.documentElement.classList.contains("dark")).toBe(false);
  });

  it("returns the resolved mode", () => {
    mockMatchMedia(false);
    const result = applyThemeMode("dark");
    expect(result).toBe("dark");
  });

  it("sets colorScheme style on documentElement", () => {
    mockMatchMedia(false);
    applyThemeMode("light");
    expect(document.documentElement.style.colorScheme).toBe("light");
  });

  it("removes disable-transitions class inside requestAnimationFrame callback", () => {
    mockMatchMedia(false);
    // Stub rAF to invoke the callback synchronously so line 19 is covered
    vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
      cb(0);
      return 0;
    });

    applyThemeMode("light");
    expect(document.documentElement.classList.contains("disable-transitions")).toBe(false);

    vi.unstubAllGlobals();
  });
});

// ---------------------------------------------------------------------------
// applyThemePreset
// ---------------------------------------------------------------------------

describe("applyThemePreset", () => {
  it("sets data-theme-preset attribute", () => {
    applyThemePreset("sunset");
    expect(document.documentElement.getAttribute("data-theme-preset")).toBe("sunset");
  });
});

// ---------------------------------------------------------------------------
// subscribeToSystemTheme
// ---------------------------------------------------------------------------

describe("subscribeToSystemTheme", () => {
  it("returns a no-op unsubscribe when window is undefined", () => {
    // Simulate SSR by removing matchMedia (window is still defined in jsdom, but we skip this test path via matchMedia missing)
    const unsubscribe = subscribeToSystemTheme(() => {
      /* no-op for SSR test */
    });
    // Should not throw and should return a function
    expect(typeof unsubscribe).toBe("function");
    unsubscribe(); // should not throw
  });

  it("returns a no-op when typeof window is undefined (SSR path)", () => {
    // Temporarily stub window to undefined to cover the SSR early-return branch
    const savedWindow = globalThis.window;
    // biome-ignore lint/suspicious/noExplicitAny: intentional SSR simulation
    (globalThis as any).window = undefined;

    try {
      // Call directly — subscribeToSystemTheme checks typeof window at call time
      const unsubscribe = subscribeToSystemTheme(() => undefined);
      expect(typeof unsubscribe).toBe("function");
      unsubscribe();
    } finally {
      // biome-ignore lint/suspicious/noExplicitAny: restoring window
      (globalThis as any).window = savedWindow;
    }
  });

  it("calls onChange with 'dark' when system changes to dark", () => {
    const mql = mockMatchMedia(false);
    const onChange = vi.fn();
    subscribeToSystemTheme(onChange);
    mql.dispatchChange(true);
    expect(onChange).toHaveBeenCalledWith("dark");
  });

  it("calls onChange with 'light' when system changes to light", () => {
    const mql = mockMatchMedia(true);
    const onChange = vi.fn();
    subscribeToSystemTheme(onChange);
    mql.dispatchChange(false);
    expect(onChange).toHaveBeenCalledWith("light");
  });

  it("removes the event listener when unsubscribe is called", () => {
    const mql = mockMatchMedia(false);
    const onChange = vi.fn();
    const unsubscribe = subscribeToSystemTheme(onChange);
    unsubscribe();
    expect(mql.removeEventListener).toHaveBeenCalled();
  });
});
