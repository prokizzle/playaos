import { beforeEach, describe, expect, it, vi } from "vitest";

const { jar } = vi.hoisted(() => ({ jar: { get: vi.fn(), set: vi.fn(), delete: vi.fn() } }));
vi.mock("next/headers", () => ({ cookies: async () => jar }));

import { EVENT_SELECTION_COOKIE } from "./event-selection";
import { forgetEventSelection, rememberEventSelection } from "./remember-event-selection";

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

describe("forgetEventSelection (#2509 review round 4)", () => {
  beforeEach(() => {
    jar.get.mockReset();
    jar.delete.mockReset();
  });

  it("clears the cookie when it still holds the refused selection", async () => {
    jar.get.mockReturnValue({ name: EVENT_SELECTION_COOKIE, value: `${EVENT_A}:2027` });
    await forgetEventSelection(`${EVENT_A}:2027`);
    expect(jar.delete).toHaveBeenCalledWith(EVENT_SELECTION_COOKIE);
  });

  it("keeps a selection remembered since then, and ignores an unparseable value", async () => {
    jar.get.mockReturnValue({ name: EVENT_SELECTION_COOKIE, value: EVENT_A });
    await forgetEventSelection(`${EVENT_A}:2027`);
    await forgetEventSelection("not-an-event");
    expect(jar.delete).not.toHaveBeenCalled();
  });
});
