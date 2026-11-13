import { beforeEach, describe, expect, it, vi } from "vitest";

const { jar } = vi.hoisted(() => ({ jar: { get: vi.fn(), set: vi.fn() } }));
vi.mock("next/headers", () => ({ cookies: async () => jar }));

import { EVENT_CONTEXT_COOKIE } from "./event-context-cookie";
import { rememberEventSelection } from "./remember-event-selection";

const EVENT_A = "11111111-1111-4111-8111-111111111111";

describe("rememberEventSelection (playa-0i3qp.11.124)", () => {
  beforeEach(() => {
    jar.get.mockReset();
    jar.set.mockReset();
  });

  it.each([EVENT_A, "year:2026"])("writes a new selection (%s) as an httpOnly host cookie", async (value) => {
    jar.get.mockReturnValue(undefined);
    await rememberEventSelection(value);
    expect(jar.set).toHaveBeenCalledWith(
      EVENT_CONTEXT_COOKIE,
      value,
      expect.objectContaining({ httpOnly: true, path: "/", sameSite: "lax" }),
    );
    expect(jar.set.mock.calls[0]?.[2]).not.toHaveProperty("domain");
  });

  it("does not write when the cookie already holds the selection", async () => {
    jar.get.mockReturnValue({ name: EVENT_CONTEXT_COOKIE, value: "year:2026" });
    await rememberEventSelection("year:2026");
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("replaces a remembered event with a year selection", async () => {
    jar.get.mockReturnValue({ name: EVENT_CONTEXT_COOKIE, value: EVENT_A });
    await rememberEventSelection("year:2026");
    expect(jar.set).toHaveBeenCalledWith(EVENT_CONTEXT_COOKIE, "year:2026", expect.any(Object));
  });

  it("expires the cookie on an explicit clear", async () => {
    jar.get.mockReturnValue({ name: EVENT_CONTEXT_COOKIE, value: EVENT_A });
    await rememberEventSelection("");
    expect(jar.set).toHaveBeenCalledWith(EVENT_CONTEXT_COOKIE, "", expect.objectContaining({ maxAge: 0, path: "/" }));
  });

  it("does nothing on a clear when nothing is remembered", async () => {
    jar.get.mockReturnValue(undefined);
    await rememberEventSelection("");
    expect(jar.set).not.toHaveBeenCalled();
  });

  it.each(["not-an-event", "year:26", "year:1999", "2026"])(
    "ignores a value the middleware would not accept (%s)",
    async (value) => {
      jar.get.mockReturnValue({ name: EVENT_CONTEXT_COOKIE, value: EVENT_A });
      await rememberEventSelection(value);
      expect(jar.set).not.toHaveBeenCalled();
    },
  );
});
