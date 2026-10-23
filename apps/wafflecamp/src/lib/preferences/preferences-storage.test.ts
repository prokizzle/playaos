import { describe, expect, it, vi } from "vitest";

const { mockSetValueToCookie, mockSetClientCookie, mockSetLocalStorageValue, mockPersistence } = vi.hoisted(() => ({
  mockSetValueToCookie: vi.fn(),
  mockSetClientCookie: vi.fn(),
  mockSetLocalStorageValue: vi.fn(),
  mockPersistence: {} as Record<string, string>,
}));

vi.mock("@/server/server-actions", () => ({
  setValueToCookie: mockSetValueToCookie,
}));

vi.mock("../cookie.client", () => ({
  setClientCookie: mockSetClientCookie,
}));

vi.mock("../local-storage.client", () => ({
  setLocalStorageValue: mockSetLocalStorageValue,
}));

vi.mock("./preferences-config", () => ({
  PREFERENCE_PERSISTENCE: mockPersistence,
}));

import { persistPreference } from "./preferences-storage";

describe("persistPreference", () => {
  it("calls setClientCookie for client-cookie mode", async () => {
    mockPersistence.theme_mode = "client-cookie";
    await persistPreference("theme_mode", "dark");
    expect(mockSetClientCookie).toHaveBeenCalledWith("theme_mode", "dark");
  });

  it("calls setValueToCookie for server-cookie mode", async () => {
    mockPersistence.theme_preset = "server-cookie";
    await persistPreference("theme_preset", "default");
    expect(mockSetValueToCookie).toHaveBeenCalledWith("theme_preset", "default");
  });

  it("calls setLocalStorageValue for localStorage mode", async () => {
    mockPersistence.font = "localStorage";
    await persistPreference("font", "mono");
    expect(mockSetLocalStorageValue).toHaveBeenCalledWith("font", "mono");
  });

  it("does nothing for 'none' mode", async () => {
    mockPersistence.content_layout = "none";
    await persistPreference("content_layout", "centered");
    expect(mockSetClientCookie).not.toHaveBeenCalledWith("content_layout", expect.anything());
    expect(mockSetValueToCookie).not.toHaveBeenCalledWith("content_layout", expect.anything());
    expect(mockSetLocalStorageValue).not.toHaveBeenCalledWith("content_layout", expect.anything());
  });

  it("does nothing for an unrecognized persistence mode (default case)", async () => {
    mockPersistence.navbar_style = "unknown-mode";
    await expect(persistPreference("navbar_style", "sticky")).resolves.toBeUndefined();
  });
});
