import { describe, expect, it, vi } from "vitest";

// Mock the env var before importing
vi.stubEnv("INTEGRATION_ENCRYPTION_KEY", "a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6"); // 32 chars

import { decryptCredentials, encryptCredentials } from "./integration";

describe("integration encryption", () => {
  it("round-trips an object through encrypt/decrypt", () => {
    const original = { apiKey: "re_test_123", secret: "s3cret" };
    const encrypted = encryptCredentials(original);
    expect(encrypted).not.toContain("re_test_123");
    expect(encrypted).not.toContain("s3cret");
    const decrypted = decryptCredentials(encrypted);
    expect(decrypted).toEqual(original);
  });

  it("produces different ciphertexts for the same input (random IV)", () => {
    const original = { apiKey: "re_test_123" };
    const a = encryptCredentials(original);
    const b = encryptCredentials(original);
    expect(a).not.toEqual(b);
  });

  it("throws on tampered ciphertext", () => {
    const encrypted = encryptCredentials({ key: "value" });
    const tampered = `${encrypted.slice(0, -4)}XXXX`;
    expect(() => decryptCredentials(tampered)).toThrow();
  });
});
