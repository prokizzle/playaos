import { act, renderHook } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { openMemberPaymentCheckout, useMemberPayment, validateMemberPaymentCheckout } from "./use-member-payment";

const checkout = { provider: "givebutter" as const, url: "https://givebutter.com/camp", modalSupported: true };
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});
it.each([
  "javascript:alert(1)",
  "//evil.test",
  "data:text/html,hello",
  "ftp://evil.test",
  "https://user:pass@evil.test",
])("rejects unsafe checkout URL %s", (url) => {
  expect(() => validateMemberPaymentCheckout({ ...checkout, url })).toThrow();
});
it.each([
  ["givebutter", true, true],
  ["givebutter", false, false],
  ["crowded", true, false],
] as const)(
  "launches %s modal=%s with provider-specific window features and severed opener",
  (provider, modalSupported, popup) => {
    const handle = { opener: {}, location: { replace: vi.fn() }, close: vi.fn() };
    const open = vi.spyOn(window, "open").mockReturnValue(handle as unknown as Window);
    handle.location.replace.mockImplementation(() => expect(handle.opener).toBeNull());
    expect(openMemberPaymentCheckout({ ...checkout, provider, modalSupported })).toBe("opened");
    expect(open).toHaveBeenCalledWith("about:blank", "_blank", popup ? "popup,width=600,height=800" : undefined);
    expect(handle.location.replace).toHaveBeenCalledWith(checkout.url);
  },
);
it("closes a retained blank window when safe navigation fails", () => {
  const handle = {
    opener: {},
    location: {
      replace: vi.fn(() => {
        throw new Error("Navigation failed");
      }),
    },
    close: vi.fn(),
  };
  vi.spyOn(window, "open").mockReturnValue(handle as unknown as Window);
  expect(() => openMemberPaymentCheckout(checkout)).toThrow("Navigation failed");
  expect(handle.close).toHaveBeenCalledOnce();
});
it("prevents duplicate checkout requests and ignores identity changes before launch", async () => {
  let resolve: (value: typeof checkout) => void = () => undefined;
  const getCheckout = vi.fn(
    () =>
      new Promise<typeof checkout>((done) => {
        resolve = done;
      }),
  );
  const openCheckout = vi.fn();
  const { result, rerender } = renderHook(
    ({ ownerKey }) => useMemberPayment({ ownerKey, actions: { getCheckout, openCheckout } }),
    { initialProps: { ownerKey: "one" } },
  );
  let pending: Promise<void> = Promise.resolve();
  act(() => {
    pending = result.current.launch();
    void result.current.launch();
  });
  expect(getCheckout).toHaveBeenCalledOnce();
  rerender({ ownerKey: "two" });
  await act(async () => {
    resolve(checkout);
    await pending;
  });
  expect(openCheckout).not.toHaveBeenCalled();
  expect(result.current.status).toBe("idle");
});
it("handles launcher cancellation and retries launch errors without claiming payment", async () => {
  const openCheckout = vi
    .fn()
    .mockRejectedValueOnce(new Error("Checkout unavailable"))
    .mockResolvedValueOnce("canceled")
    .mockResolvedValue("opened");
  const { result } = renderHook(() =>
    useMemberPayment({ actions: { getCheckout: async () => checkout, openCheckout } }),
  );
  await act(async () => result.current.launch());
  expect(result.current.error).toEqual(new Error("Checkout unavailable"));
  expect(result.current.status).toBe("idle");
  await act(async () => result.current.launch());
  expect(result.current.error).toBeNull();
  expect(result.current.status).toBe("idle");
  await act(async () => result.current.launch());
  expect(result.current.status).toBe("pending");
});
it("confirms only through the explicit canonical status action", async () => {
  const confirmPayment = vi.fn().mockResolvedValueOnce("pending").mockResolvedValueOnce("confirmed");
  const { result } = renderHook(() =>
    useMemberPayment({ actions: { getCheckout: async () => checkout, openCheckout: () => "opened", confirmPayment } }),
  );
  await act(async () => result.current.launch());
  expect(confirmPayment).not.toHaveBeenCalled();
  expect(result.current.status).toBe("pending");
  await act(async () => result.current.checkStatus());
  expect(result.current.status).toBe("pending");
  await act(async () => result.current.checkStatus());
  expect(result.current.status).toBe("confirmed");
});

it("falls back to safe same-page navigation when an asynchronous popup is blocked", () => {
  const assign = vi.fn();
  vi.stubGlobal("window", { open: vi.fn().mockReturnValue(null), location: { assign } });
  expect(openMemberPaymentCheckout(checkout)).toBe("opened");
  expect(assign).toHaveBeenCalledWith(checkout.url);
});

it("ignores late canonical confirmation after an owner switch", async () => {
  let resolve: (value: "confirmed") => void = () => undefined;
  const confirmPayment = () =>
    new Promise<"confirmed">((done) => {
      resolve = done;
    });
  const { result, rerender } = renderHook(
    ({ ownerKey }) => useMemberPayment({ ownerKey, actions: { getCheckout: async () => checkout, confirmPayment } }),
    { initialProps: { ownerKey: "one" } },
  );
  let checking: Promise<void> = Promise.resolve();
  act(() => {
    checking = result.current.checkStatus();
  });
  rerender({ ownerKey: "two" });
  await act(async () => {
    resolve("confirmed");
    await checking;
  });
  expect(result.current.status).toBe("idle");
});

it("blocks direct launch calls after canonical confirmation until the owner changes", async () => {
  const getCheckout = vi.fn().mockResolvedValue(checkout);
  const openCheckout = vi.fn().mockReturnValue("opened");
  const confirmPayment = vi.fn().mockResolvedValue("confirmed");
  const { result, rerender } = renderHook(
    ({ ownerKey }) => useMemberPayment({ ownerKey, actions: { getCheckout, openCheckout, confirmPayment } }),
    { initialProps: { ownerKey: "one" } },
  );
  await act(async () => result.current.launch());
  await act(async () => result.current.checkStatus());
  await act(async () => result.current.launch());
  expect(result.current.status).toBe("confirmed");
  expect(getCheckout).toHaveBeenCalledOnce();
  expect(openCheckout).toHaveBeenCalledOnce();
  rerender({ ownerKey: "two" });
  await act(async () => result.current.launch());
  expect(getCheckout).toHaveBeenCalledTimes(2);
});

it("blocks direct checkout when a host supplies an unavailable reason", async () => {
  const getCheckout = vi.fn();
  const { result } = renderHook(() =>
    useMemberPayment({ actions: { getCheckout }, unavailableReason: "Not configured" }),
  );
  await act(async () => result.current.launch());
  expect(getCheckout).not.toHaveBeenCalled();
});

function deferredCheckout() {
  let resolve: (value: typeof checkout) => void = () => undefined;
  let reject: (cause: unknown) => void = () => undefined;
  const promise = new Promise<typeof checkout>((done, fail) => {
    resolve = done;
    reject = fail;
  });
  return { promise, resolve, reject };
}
function blankTab() {
  return { opener: {} as unknown, closed: false, close: vi.fn(), location: { replace: vi.fn() } };
}
it("reserves and detaches a normal tab before awaiting checkout and does not reserve duplicates or confirmed launches", async () => {
  const tab = blankTab();
  const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
  const deferred = deferredCheckout();
  const getCheckout = vi.fn(() => {
    expect(open).toHaveBeenCalledOnce();
    expect(tab.opener).toBeNull();
    return deferred.promise;
  });
  const { result } = renderHook(() =>
    useMemberPayment({ actions: { getCheckout, confirmPayment: async () => "confirmed" } }),
  );
  let launch = Promise.resolve();
  act(() => {
    launch = result.current.launch();
    void result.current.launch();
  });
  expect(open).toHaveBeenCalledWith("about:blank", "_blank");
  expect(tab.location.replace).not.toHaveBeenCalled();
  await act(async () => {
    deferred.resolve(checkout);
    await launch;
  });
  expect(tab.location.replace).toHaveBeenCalledWith(checkout.url);
  expect(tab.close).not.toHaveBeenCalled();
  await act(async () => result.current.checkStatus());
  await act(async () => result.current.launch());
  expect(open).toHaveBeenCalledOnce();
});
it("never reserves a browser window for an injected widget launcher", async () => {
  const open = vi.spyOn(window, "open").mockImplementation(() => {
    throw new Error("Unexpected window");
  });
  const { result } = renderHook(() =>
    useMemberPayment({ actions: { getCheckout: async () => checkout, openCheckout: () => "canceled" } }),
  );
  await act(async () => result.current.launch());
  expect(open).not.toHaveBeenCalled();
  expect(result.current.status).toBe("idle");
});
it.each(["server rejection", "unsafe URL"])("closes its reserved blank tab on %s", async (failure) => {
  const tab = blankTab();
  vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
  const getCheckout = async () => {
    if (failure === "server rejection") throw new Error("Unavailable");
    return { ...checkout, url: "javascript:alert(1)" };
  };
  const { result } = renderHook(() => useMemberPayment({ actions: { getCheckout } }));
  await act(async () => result.current.launch());
  expect(tab.close).toHaveBeenCalledOnce();
  expect(tab.location.replace).not.toHaveBeenCalled();
  expect(result.current.error).toBeInstanceOf(Error);
});
it.each(["owner switch", "unmount"])(
  "closes the pending tab immediately on %s and ignores its delayed response",
  async (change) => {
    const tab = blankTab();
    vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
    const deferred = deferredCheckout();
    const { result, rerender, unmount } = renderHook(
      ({ ownerKey }) => useMemberPayment({ ownerKey, actions: { getCheckout: () => deferred.promise } }),
      { initialProps: { ownerKey: "one" } },
    );
    let launch = Promise.resolve();
    act(() => {
      launch = result.current.launch();
    });
    if (change === "unmount") unmount();
    else {
      rerender({ ownerKey: "two" });
      rerender({ ownerKey: "one" });
    }
    expect(tab.close).toHaveBeenCalledOnce();
    await act(async () => {
      deferred.resolve(checkout);
      await launch;
    });
    expect(tab.location.replace).not.toHaveBeenCalled();
    expect(tab.close).toHaveBeenCalledOnce();
  },
);
it("treats a user-closed pending tab as cancellation without reopening or redirecting", async () => {
  const tab = blankTab();
  const open = vi.spyOn(window, "open").mockReturnValue(tab as unknown as Window);
  const deferred = deferredCheckout();
  const { result } = renderHook(() => useMemberPayment({ actions: { getCheckout: () => deferred.promise } }));
  let launch = Promise.resolve();
  act(() => {
    launch = result.current.launch();
  });
  tab.closed = true;
  await act(async () => {
    deferred.resolve(checkout);
    await launch;
  });
  expect(open).toHaveBeenCalledOnce();
  expect(tab.location.replace).not.toHaveBeenCalled();
  expect(result.current.status).toBe("idle");
  expect(result.current.error).toBeNull();
});
