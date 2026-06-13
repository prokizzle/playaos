import { describe, expect, it } from "vitest";

import {
  ApiError,
  ConflictError,
  ForbiddenError,
  isDatabaseConflictError,
  NotFoundError,
  TooManyRequestsError,
  UnauthenticatedError,
  ValidationError,
} from "./errors";

describe("API error classes", () => {
  it("ApiError stores code, status, and optional extra", () => {
    const e = new ApiError("oops", "UNKNOWN", 500, { hint: "x" });
    expect(e).toBeInstanceOf(Error);
    expect(e.name).toBe("ApiError");
    expect(e.message).toBe("oops");
    expect(e.code).toBe("UNKNOWN");
    expect(e.statusCode).toBe(500);
    expect(e.extra).toEqual({ hint: "x" });
  });

  it("UnauthenticatedError defaults to 401", () => {
    const e = new UnauthenticatedError();
    expect(e.code).toBe("AUTH_REQUIRED");
    expect(e.statusCode).toBe(401);
  });

  it("ForbiddenError defaults to 403", () => {
    const e = new ForbiddenError("nope");
    expect(e.code).toBe("FORBIDDEN");
    expect(e.statusCode).toBe(403);
    expect(e.message).toBe("nope");
  });

  it("NotFoundError with id includes id in message", () => {
    const withId = new NotFoundError("Widget", "w-9");
    expect(withId.message).toBe("Widget not found: w-9");
    const bare = new NotFoundError("Widget");
    expect(bare.message).toBe("Widget not found");
    expect(withId.code).toBe("NOT_FOUND");
  });

  it("ValidationError attaches fields in extra when provided", () => {
    const withFields = new ValidationError("Bad", { email: "invalid" });
    expect(withFields.extra).toEqual({ fields: { email: "invalid" } });
    const noFields = new ValidationError("Bad");
    expect(noFields.extra).toBeUndefined();
  });

  it("ConflictError and TooManyRequestsError set expected codes", () => {
    const c = new ConflictError("dup");
    expect(c.statusCode).toBe(409);
    const r = new TooManyRequestsError(42);
    expect(r.statusCode).toBe(429);
    expect(r.extra).toEqual({ retryAfter: 42 });
    expect(r.retryAfterSeconds).toBe(42);
  });

  it("detects database conflict errors from known Postgres and constraint messages", () => {
    expect(isDatabaseConflictError(new Error("23505: duplicate key value violates unique constraint"))).toBe(true);
    expect(isDatabaseConflictError("duplicate key value violates constraint")).toBe(true);
    expect(isDatabaseConflictError("violates unique constraint")).toBe(true);
    expect(isDatabaseConflictError(new Error("connection reset"))).toBe(false);
    // raw Drizzle/node-postgres error shape: plain object with code property
    expect(isDatabaseConflictError({ code: "23505" })).toBe(true);
    expect(isDatabaseConflictError({ code: "23503" })).toBe(false);
    // non-Error thrown value that isn't a conflict
    expect(isDatabaseConflictError(42)).toBe(false);
  });
});
