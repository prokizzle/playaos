import { beforeEach, describe, expect, it, vi } from "vitest";

// Side-effect import first: register vi.mock factories before ./actions loads.
import "./actions.test-harness";

import { getAdminUsers, getApplications, getInterviewerWorkload } from "./actions";
import { drizzleFindManyQueue, drizzleSelectQueue, resetDrizzleMock } from "./actions.test-harness";

describe("getApplications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("fetches all applications when status is 'all'", async () => {
    const mockApp = {
      application: { id: "app-1", status: "pending" },
      profile: { id: "user-1", name: "Test User", email: "test@example.com", phone: null },
      referred_by: null,
    };
    drizzleSelectQueue.push([mockApp]);

    const result = await getApplications("all");

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("app-1");
  });

  it("filters by status when not 'all'", async () => {
    const mockApp = {
      application: { id: "app-1", status: "pending" },
      profile: { id: "user-1", name: "Test User", email: "test@example.com", phone: null },
      referred_by: null,
    };
    drizzleSelectQueue.push([mockApp]);

    const result = await getApplications("pending");

    expect(result).toHaveLength(1);
  });

  it("returns empty array when no applications found", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications();

    expect(result).toEqual([]);
  });

  it("filters by search when provided", async () => {
    const mockApps = [
      {
        application: { id: "app-1", status: "pending" },
        profile: { id: "user-1", name: "Test User", email: "test@example.com", phone: null },
        referred_by: null,
      },
      {
        application: { id: "app-2", status: "pending" },
        profile: { id: "user-2", name: "Other User", email: "other@example.com", phone: null },
        referred_by: null,
      },
    ];
    drizzleSelectQueue.push(mockApps);

    const result = await getApplications({ search: "test" });

    expect(result).toHaveLength(1);
    expect(result[0].profile?.name).toBe("Test User");
  });
});

describe("getApplications - additional filters", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("accepts object filters with status field", async () => {
    const mockApp = {
      application: { id: "app-1", status: "pending" },
      profile: { id: "user-1", name: "Test User", email: "test@example.com", phone: null },
      referred_by: null,
    };
    drizzleSelectQueue.push([mockApp]);

    const result = await getApplications({ status: "pending" });

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("app-1");
  });

  it("filters by virginBurner true", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications({ virginBurner: true });

    expect(result).toEqual([]);
  });

  it("filters by virginBurner false", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications({ virginBurner: false });

    expect(result).toEqual([]);
  });

  it("filters by hasReferral true (isNotNull)", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications({ hasReferral: true });

    expect(result).toEqual([]);
  });

  it("filters by hasReferral false (isNull)", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications({ hasReferral: false });

    expect(result).toEqual([]);
  });

  it("search matches by email when name does not match", async () => {
    const mockApps = [
      {
        application: { id: "app-1", status: "pending" },
        profile: { id: "user-1", name: "Alice Jones", email: "alice-special@example.com", phone: null },
        referred_by: null,
      },
      {
        application: { id: "app-2", status: "pending" },
        profile: { id: "user-2", name: "Bob Smith", email: "bob@example.com", phone: null },
        referred_by: null,
      },
    ];
    drizzleSelectQueue.push(mockApps);

    const result = await getApplications({ search: "alice-special" });

    expect(result).toHaveLength(1);
    expect(result[0].profile?.email).toBe("alice-special@example.com");
  });

  it("search filters out apps with null profile", async () => {
    const mockApps = [
      {
        application: { id: "app-1", status: "pending" },
        profile: null,
        referred_by: null,
      },
    ];
    drizzleSelectQueue.push(mockApps);

    const result = await getApplications({ search: "test" });

    expect(result).toHaveLength(0);
  });

  it("search filters out apps with null name and null email", async () => {
    const mockApps = [
      {
        application: { id: "app-1", status: "pending" },
        profile: { id: "user-1", name: null, email: undefined, phone: null },
        referred_by: null,
      },
    ];
    drizzleSelectQueue.push(mockApps);

    const result = await getApplications({ search: "test" });

    expect(result).toHaveLength(0);
  });

  it("returns all when called with no arguments", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications();

    expect(result).toEqual([]);
  });

  it("returns all when called with undefined", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications(undefined);

    expect(result).toEqual([]);
  });
});

describe("getAdminUsers", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("returns list of admin users", async () => {
    const mockAdmins = [
      { id: "admin-1", name: "Admin One" },
      { id: "admin-2", name: "Admin Two" },
    ];
    drizzleFindManyQueue.push(mockAdmins);

    const result = await getAdminUsers();

    expect(result).toEqual(mockAdmins);
  });

  it("returns empty array when no admins found", async () => {
    drizzleFindManyQueue.push([]);

    const result = await getAdminUsers();

    expect(result).toEqual([]);
  });
});

describe("getInterviewerWorkload", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("returns interviewer workload data", async () => {
    const mockWorkload = [
      { id: "i-1", name: "Interviewer 1", pendingInterviews: 2 },
      { id: "i-2", name: "Interviewer 2", pendingInterviews: 5 },
    ];
    drizzleSelectQueue.push(mockWorkload);

    const result = await getInterviewerWorkload();

    expect(result).toEqual(mockWorkload);
  });

  it("returns empty array when no workload data", async () => {
    drizzleSelectQueue.push([]);

    const result = await getInterviewerWorkload();

    expect(result).toEqual([]);
  });
});
