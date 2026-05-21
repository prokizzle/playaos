import { afterEach, describe, expect, it } from "vitest";

import { decryptCredentials, encryptCredentials } from "./integration";

describe("encryptCredentials / decryptCredentials", () => {
  const thirtyTwoCharKey = "plv0-test-enc-key-not-production";
  const saved = process.env.INTEGRATION_ENCRYPTION_KEY;

  afterEach(() => {
    if (saved === undefined) {
      delete process.env.INTEGRATION_ENCRYPTION_KEY;
    } else {
      process.env.INTEGRATION_ENCRYPTION_KEY = saved;
    }
  });

  it("throws when INTEGRATION_ENCRYPTION_KEY is not set", () => {
    delete process.env.INTEGRATION_ENCRYPTION_KEY;
    expect(() => encryptCredentials({})).toThrow("INTEGRATION_ENCRYPTION_KEY is not set");
  });

  it("round-trips JSON payloads with a 32-byte UTF-8 key", () => {
    process.env.INTEGRATION_ENCRYPTION_KEY = thirtyTwoCharKey;
    const payload = { token: "abc", meta: { n: 1 }, flag: true };
    const sealed = encryptCredentials(payload);
    expect(decryptCredentials(sealed)).toEqual(payload);
  });
});
