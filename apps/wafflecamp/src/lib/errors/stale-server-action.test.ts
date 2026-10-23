import { describe, expect, it } from "vitest";

import { isStaleServerActionError } from "./stale-server-action";

/**
 * Message shape Next.js produces, including the docs URL it appends. Copied from
 * the production payload captured on WAFFLES-ADMIN-99.
 */
const SERVER_STALE_ACTION_MESSAGE =
  "Failed to find Server Action. This request might be from an older or newer deployment.\n" +
  "Read more: https://nextjs.org/docs/messages/failed-to-find-server-action";

/** Client-side counterpart thrown by UnrecognizedActionError (WAFFLES-ADMIN-8C). */
const CLIENT_STALE_ACTION_MESSAGE =
  'Failed to find Server Action "4065e6b0c1a2b3c4d5e6f7a8b9c0d1e2f3a4b5c6". ' +
  "This request might be from an older or newer deployment.\n" +
  "Read more: https://nextjs.org/docs/messages/failed-to-find-server-action";

describe("isStaleServerActionError", () => {
  it("matches the server-side Error captured by onRequestError", () => {
    const error = new Error(SERVER_STALE_ACTION_MESSAGE);
    error.name = "Error";

    expect(isStaleServerActionError(error)).toBe(true);
  });

  it("matches a bare message string", () => {
    expect(isStaleServerActionError(SERVER_STALE_ACTION_MESSAGE)).toBe(true);
  });

  it("matches the client-side UnrecognizedActionError message", () => {
    expect(isStaleServerActionError(CLIENT_STALE_ACTION_MESSAGE)).toBe(true);
  });

  it("matches when only the docs URL survives serialization", () => {
    expect(isStaleServerActionError("Read more: https://nextjs.org/docs/messages/failed-to-find-server-action")).toBe(
      true,
    );
  });

  it("matches a plain DOM-error-like rejection reason", () => {
    expect(isStaleServerActionError({ message: SERVER_STALE_ACTION_MESSAGE })).toBe(true);
  });

  it("ignores unrelated errors, empty values, and non-message shapes", () => {
    expect(isStaleServerActionError(new Error("Failed to load application counts"))).toBe(false);
    expect(isStaleServerActionError("TypeError: fetch failed")).toBe(false);
    expect(isStaleServerActionError(new Error(""))).toBe(false);
    expect(isStaleServerActionError(undefined)).toBe(false);
    expect(isStaleServerActionError(null)).toBe(false);
    expect(isStaleServerActionError(42)).toBe(false);
    expect(isStaleServerActionError({})).toBe(false);
    expect(isStaleServerActionError({ message: 42 })).toBe(false);
    expect(isStaleServerActionError({ isTrusted: true, type: "error" })).toBe(false);
  });
});
