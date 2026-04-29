import { createClient } from "@playaos/api-client";
import { QueryClient } from "@tanstack/react-query";
import { renderHook } from "@testing-library/react";
import { describe, expect, it } from "vitest";

import { PlayaOSProvider, usePlayaOSClient } from "./provider.js";

const client = createClient({ baseUrl: "https://test.playaos.app", apiKey: "pk_live_test" });

describe("PlayaOSProvider", () => {
  it("provides the client via context", () => {
    const { result } = renderHook(() => usePlayaOSClient(), {
      wrapper: ({ children }) => <PlayaOSProvider client={client}>{children}</PlayaOSProvider>,
    });
    expect(result.current).toBe(client);
  });

  it("accepts a custom QueryClient", () => {
    const qc = new QueryClient();
    const { result } = renderHook(() => usePlayaOSClient(), {
      wrapper: ({ children }) => (
        <PlayaOSProvider client={client} queryClient={qc}>
          {children}
        </PlayaOSProvider>
      ),
    });
    expect(result.current).toBe(client);
  });
});

describe("usePlayaOSClient outside provider", () => {
  it("throws a clear error", () => {
    expect(() => renderHook(() => usePlayaOSClient())).toThrow(/PlayaOSProvider/);
  });
});
