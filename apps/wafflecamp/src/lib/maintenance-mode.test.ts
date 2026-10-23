import { afterEach, describe, expect, it, vi } from "vitest";

import {
  isMaintenanceMode,
  isScholarshipsInMaintenanceMode,
  requireScholarshipsNotInMaintenanceMode,
  shouldServeMaintenance,
} from "./maintenance-mode";

describe("scholarships maintenance mode", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("returns false when env var is undefined", () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", undefined);
    expect(isScholarshipsInMaintenanceMode()).toBe(false);
  });

  it("returns false when env var is empty string", () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "");
    expect(isScholarshipsInMaintenanceMode()).toBe(false);
  });

  it("returns true when env var = 'true'", () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "true");
    expect(isScholarshipsInMaintenanceMode()).toBe(true);
  });

  it("requireScholarshipsNotInMaintenanceMode throws when active", () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "true");
    expect(() => requireScholarshipsNotInMaintenanceMode()).toThrow(/maintenance/i);
  });

  it("requireScholarshipsNotInMaintenanceMode is a no-op when inactive", () => {
    vi.stubEnv("SCHOLARSHIPS_MAINTENANCE_MODE", "");
    expect(() => requireScholarshipsNotInMaintenanceMode()).not.toThrow();
  });
});

describe("site-wide maintenance mode", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("is off unless MAINTENANCE_MODE is exactly 'true'", () => {
    vi.stubEnv("MAINTENANCE_MODE", undefined);
    expect(isMaintenanceMode()).toBe(false);
    vi.stubEnv("MAINTENANCE_MODE", "");
    expect(isMaintenanceMode()).toBe(false);
    vi.stubEnv("MAINTENANCE_MODE", "1");
    expect(isMaintenanceMode()).toBe(false);
    vi.stubEnv("MAINTENANCE_MODE", "true");
    expect(isMaintenanceMode()).toBe(true);
  });

  it("never serves maintenance when the flag is off", () => {
    vi.stubEnv("MAINTENANCE_MODE", "");
    expect(shouldServeMaintenance("/member/dashboard")).toBe(false);
  });

  it("serves maintenance for page routes when the flag is on", () => {
    vi.stubEnv("MAINTENANCE_MODE", "true");
    expect(shouldServeMaintenance("/member/dashboard")).toBe(true);
    expect(shouldServeMaintenance("/admin/members")).toBe(true);
    expect(shouldServeMaintenance("/")).toBe(true);
  });

  it("exempts the API, Next internals and the maintenance page", () => {
    vi.stubEnv("MAINTENANCE_MODE", "true");
    expect(shouldServeMaintenance("/api/cron/reminders")).toBe(false);
    expect(shouldServeMaintenance("/api/webhooks/givebutter")).toBe(false);
    expect(shouldServeMaintenance("/_next/static/chunk.js")).toBe(false);
    expect(shouldServeMaintenance("/maintenance")).toBe(false);
  });
});
