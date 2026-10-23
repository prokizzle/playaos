import { describe, expect, it } from "vitest";

import { GoogleAuthError } from "./errors";

describe("GoogleAuthError", () => {
  it("preserves message, code, name, and cause", () => {
    const cause = { error: "invalid_grant" };
    const error = new GoogleAuthError("Refresh token revoked", "INVALID_GRANT", cause);

    expect(error).toBeInstanceOf(Error);
    expect(error.name).toBe("GoogleAuthError");
    expect(error.message).toBe("Refresh token revoked");
    expect(error.code).toBe("INVALID_GRANT");
    expect(error.cause).toBe(cause);
  });
});
