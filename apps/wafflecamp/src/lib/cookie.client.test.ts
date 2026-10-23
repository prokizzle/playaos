import { afterEach, describe, expect, it } from "vitest";

import { deleteClientCookie, getClientCookie, setClientCookie } from "./cookie.client";

afterEach(() => {
  // Clear all cookies between tests by setting them to expired
  document.cookie.split(";").forEach((c) => {
    const key = c.split("=")[0].trim();
    document.cookie = `${key}=; expires=Thu, 01 Jan 1970 00:00:00 UTC; path=/`;
  });
});

describe("setClientCookie", () => {
  it("sets a cookie with the given key and value", () => {
    setClientCookie("theme", "dark");
    expect(document.cookie).toContain("theme=dark");
  });

  it("accepts a custom expiry in days", () => {
    // Just verify it doesn't throw and the cookie is set
    setClientCookie("pref", "value", 30);
    expect(document.cookie).toContain("pref=value");
  });
});

describe("getClientCookie", () => {
  it("returns the value of a set cookie", () => {
    setClientCookie("lang", "en");
    expect(getClientCookie("lang")).toBe("en");
  });

  it("returns undefined for a cookie that does not exist", () => {
    expect(getClientCookie("nonexistent")).toBeUndefined();
  });

  it("returns the correct value when multiple cookies are set", () => {
    setClientCookie("a", "1");
    setClientCookie("b", "2");
    expect(getClientCookie("a")).toBe("1");
    expect(getClientCookie("b")).toBe("2");
  });
});

describe("deleteClientCookie", () => {
  it("removes the cookie by setting an expired date", () => {
    setClientCookie("temp", "value");
    expect(document.cookie).toContain("temp=");
    deleteClientCookie("temp");
    expect(getClientCookie("temp")).toBeUndefined();
  });
});
