import { describe, expect, it, vi } from "vitest";

import {
  hasSucceededPayment,
  NO_SUCCEEDED_PAYMENT_MESSAGE,
  PAYMENT_LOOKUP_DEGRADED_MESSAGE,
  tryUsersWithSucceededPayment,
  usersWithSucceededPayment,
} from "./succeeded-payments";

interface MockResult<T> {
  data: T | null;
  error: { message: string } | null;
}

function makeClient<T>(result: MockResult<T>) {
  const limit = vi.fn(() => Promise.resolve(result));
  const eqInner = vi.fn(() => ({ limit }));
  const eqList = vi.fn(() => Promise.resolve(result));
  const eqOuter = vi.fn(() => ({ eq: eqInner }));
  const inFn = vi.fn(() => ({ eq: eqList }));
  const select = vi.fn(() => ({ eq: eqOuter, in: inFn }));
  const from = vi.fn(() => ({ select }));
  return {
    client: { from } as unknown as Parameters<typeof hasSucceededPayment>[0],
    from,
    select,
    eqOuter,
    eqInner,
    inFn,
    eqList,
    limit,
  };
}

describe("hasSucceededPayment", () => {
  it("returns true when payments exist", async () => {
    const { client, from, select, eqOuter, eqInner, limit } = makeClient({
      data: [{ id: "p1" }],
      error: null,
    });

    const result = await hasSucceededPayment(client, "user-1");

    expect(result).toBe(true);
    expect(from).toHaveBeenCalledWith("payments");
    expect(select).toHaveBeenCalledWith("id");
    expect(eqOuter).toHaveBeenCalledWith("user_id", "user-1");
    expect(eqInner).toHaveBeenCalledWith("payment_status", "succeeded");
    expect(limit).toHaveBeenCalledWith(1);
  });

  it("returns false when no payments exist", async () => {
    const { client } = makeClient({ data: [], error: null });
    expect(await hasSucceededPayment(client, "user-1")).toBe(false);
  });

  it("returns false when data is null", async () => {
    const { client } = makeClient({ data: null, error: null });
    expect(await hasSucceededPayment(client, "user-1")).toBe(false);
  });

  it("throws on query error so callers can distinguish failure from no-rows", async () => {
    const error = { message: "permission denied" };
    const { client } = makeClient({ data: null, error });
    await expect(hasSucceededPayment(client, "user-1")).rejects.toEqual(error);
  });
});

describe("usersWithSucceededPayment", () => {
  it("returns empty set without querying when userIds is empty", async () => {
    const { client, from } = makeClient({ data: [], error: null });
    const result = await usersWithSucceededPayment(client, []);
    expect(result.size).toBe(0);
    expect(from).not.toHaveBeenCalled();
  });

  it("returns the subset of users with at least one succeeded payment", async () => {
    const { client, from, select, inFn, eqList } = makeClient({
      data: [{ user_id: "u1" }, { user_id: "u3" }, { user_id: "u1" }],
      error: null,
    });

    const result = await usersWithSucceededPayment(client, ["u1", "u2", "u3"]);

    expect(Array.from(result).sort()).toEqual(["u1", "u3"]);
    expect(from).toHaveBeenCalledWith("payments");
    expect(select).toHaveBeenCalledWith("user_id");
    expect(inFn).toHaveBeenCalledWith("user_id", ["u1", "u2", "u3"]);
    expect(eqList).toHaveBeenCalledWith("payment_status", "succeeded");
  });

  it("ignores rows with null user_id", async () => {
    const { client } = makeClient({
      data: [{ user_id: "u1" }, { user_id: null as unknown as string }],
      error: null,
    });
    const result = await usersWithSucceededPayment(client, ["u1", "u2"]);
    expect(Array.from(result)).toEqual(["u1"]);
  });

  it("throws on query error so the page can surface the failure", async () => {
    const error = { message: "network down" };
    const { client } = makeClient({ data: null, error });
    await expect(usersWithSucceededPayment(client, ["u1"])).rejects.toEqual(error);
  });
});

describe("tryUsersWithSucceededPayment", () => {
  it("returns the populated Set with no error message on success", async () => {
    const { client } = makeClient({
      data: [{ user_id: "u1" }, { user_id: "u2" }],
      error: null,
    });

    const result = await tryUsersWithSucceededPayment(client, ["u1", "u2", "u3"]);

    expect(Array.from(result.users).sort()).toEqual(["u1", "u2"]);
    expect(result.errorMessage).toBeNull();
    expect(result.error).toBeNull();
  });

  it("returns the empty Set + degraded banner + captured error on failure", async () => {
    const error = { message: "permission denied" };
    const { client } = makeClient({ data: null, error });

    const result = await tryUsersWithSucceededPayment(client, ["u1"]);

    expect(result.users.size).toBe(0);
    expect(result.errorMessage).toBe(PAYMENT_LOOKUP_DEGRADED_MESSAGE);
    // The original error is preserved so the caller can log it with their own action context.
    expect(result.error).toEqual(error);
  });

  it("short-circuits on empty input without querying", async () => {
    const { client, from } = makeClient({ data: [], error: null });
    const result = await tryUsersWithSucceededPayment(client, []);
    expect(result.users.size).toBe(0);
    expect(result.errorMessage).toBeNull();
    expect(from).not.toHaveBeenCalled();
  });
});

describe("messages", () => {
  it("NO_SUCCEEDED_PAYMENT_MESSAGE references the Givebutter webhook", () => {
    expect(NO_SUCCEEDED_PAYMENT_MESSAGE).toMatch(/Givebutter/);
    expect(NO_SUCCEEDED_PAYMENT_MESSAGE).toMatch(/succeeded payment/);
  });

  it("PAYMENT_LOOKUP_DEGRADED_MESSAGE describes the disabled-until-refresh state", () => {
    expect(PAYMENT_LOOKUP_DEGRADED_MESSAGE).toMatch(/Couldn't verify/);
    expect(PAYMENT_LOOKUP_DEGRADED_MESSAGE).toMatch(/Mark Used/);
  });

  it("the two messages are distinct so admins can tell precondition-miss from infra failure", () => {
    expect(NO_SUCCEEDED_PAYMENT_MESSAGE).not.toBe(PAYMENT_LOOKUP_DEGRADED_MESSAGE);
  });
});
