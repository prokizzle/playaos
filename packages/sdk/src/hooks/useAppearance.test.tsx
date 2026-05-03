import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PlayaOSProvider } from "../PlayaOSProvider";
import { useAppearance } from "./useAppearance";

vi.mock("@playaos/api-client", () => ({
  createClient: () => ({ dues: { list: vi.fn() } }),
  ApiClientError: class ApiClientError extends Error {},
}));

describe("useAppearance", () => {
  it("returns the resolved appearance with elements + variables exposed", () => {
    let captured: ReturnType<typeof useAppearance> | undefined;
    function Probe() {
      captured = useAppearance();
      return null;
    }
    render(
      <PlayaOSProvider
        apiKey="pk_test_abc"
        organization="demo-camp"
        appearance={{
          elements: { duesCard: "bg-mybrand-50" },
          variables: { colorPrimary: "#ff0066" },
        }}
      >
        <Probe />
      </PlayaOSProvider>,
    );
    expect(captured?.elements).toEqual({ duesCard: "bg-mybrand-50" });
    expect(captured?.variables).toEqual({ colorPrimary: "#ff0066" });
  });

  it("returns empty maps (not undefined) when no appearance was passed", () => {
    let captured: ReturnType<typeof useAppearance> | undefined;
    function Probe() {
      captured = useAppearance();
      return null;
    }
    render(
      <PlayaOSProvider apiKey="pk_test_abc" organization="demo-camp">
        <Probe />
      </PlayaOSProvider>,
    );
    expect(captured?.elements).toEqual({});
    expect(captured?.variables).toEqual({});
  });

  it("throws when used outside a <PlayaOSProvider>", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    function Probe() {
      useAppearance();
      return null;
    }
    expect(() => render(<Probe />)).toThrow(/PlayaOSProvider/);
    spy.mockRestore();
  });
});
