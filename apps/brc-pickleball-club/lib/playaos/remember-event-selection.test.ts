import { beforeEach, describe, expect, it, vi } from "vitest";

const { jar } = vi.hoisted(() => ({ jar: { get: vi.fn(), set: vi.fn() } }));
vi.mock("next/headers", () => ({ cookies: async () => jar }));

import { EVENT_SELECTION_COOKIE } from "./event-selection";
import { rememberEventSelection } from "./remember-event-selection";

const EVENT_A = "11111111-1111-4111-8111-111111111111";

describe("rememberEventSelection (#2509 review)", () => {
  beforeEach(() => {
    jar.get.mockReset();
    jar.set.mockReset();
  });

  it("writes a new selection", async () => {
    jar.get.mockReturnValue(undefined);
    await rememberEventSelection(`${EVENT_A}:2027`);
    expect(jar.set).toHaveBeenCalledWith(EVENT_SELECTION_COOKIE, `${EVENT_A}:2027`, expect.any(Object));
  });

  it("does not write when the cookie already holds the selection", async () => {
    jar.get.mockReturnValue({ name: EVENT_SELECTION_COOKIE, value: `${EVENT_A}:2027` });
    await rememberEventSelection(`${EVENT_A}:2027`);
    expect(jar.set).not.toHaveBeenCalled();
  });

  it("writes when the cookie holds another selection", async () => {
    jar.get.mockReturnValue({ name: EVENT_SELECTION_COOKIE, value: EVENT_A });
    await rememberEventSelection(`${EVENT_A}:2027`);
    expect(jar.set).toHaveBeenCalledTimes(1);
  });

  it("ignores a value the proxy would not accept", async () => {
    await rememberEventSelection("not-an-event");
    expect(jar.set).not.toHaveBeenCalled();
  });
});
