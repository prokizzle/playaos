import { ForbiddenError } from "@playa-os/portal-infra/errors";
import { PgDialect } from "drizzle-orm/pg-core";
import { beforeEach, describe, expect, it, vi } from "vitest";

// Side-effect import first: register vi.mock factories before ./actions loads.
import "./actions.test-harness";

import { getAdminUsers, getApplications, getInterviewerWorkload } from "./actions";
import {
  ANNUAL_TOKEN,
  drizzleFindManyQueue,
  drizzleSelectQueue,
  mockRenderedScope,
  resetDrizzleMock,
} from "./actions.test-harness";

describe("getApplications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    resetDrizzleMock();
  });

  it("lists nothing without querying when the rendered scope is refused", async () => {
    mockRenderedScope.mockRejectedValueOnce(new ForbiddenError("Choose an event for this year"));
    expect(await getApplications(ANNUAL_TOKEN, "all")).toEqual([]);
    expect(drizzleSelectQueue).toHaveLength(0);
  });

  it("fetches all applications when status is 'all'", async () => {
    const mockApp = {
      application: { id: "app-1", status: "pending" },
      profile: { id: "user-1", name: "Test User", email: "test@example.com", phone: null },
      referred_by: null,
    };
    drizzleSelectQueue.push([mockApp]);

    const result = await getApplications(ANNUAL_TOKEN, "all");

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

    const result = await getApplications(ANNUAL_TOKEN, "pending");

    expect(result).toHaveLength(1);
  });

  it("returns empty array when no applications found", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications(ANNUAL_TOKEN);

    expect(result).toEqual([]);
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

    const result = await getApplications(ANNUAL_TOKEN, { status: "pending" });

    expect(result).toHaveLength(1);
    expect(result[0].id).toBe("app-1");
  });

  it("filters by virginBurner true", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications(ANNUAL_TOKEN, { virginBurner: true });

    expect(result).toEqual([]);
  });

  it("filters by virginBurner false", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications(ANNUAL_TOKEN, { virginBurner: false });

    expect(result).toEqual([]);
  });

  it("filters by hasReferral true (isNotNull)", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications(ANNUAL_TOKEN, { hasReferral: true });

    expect(result).toEqual([]);
  });

  it("filters by hasReferral false (isNull)", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications(ANNUAL_TOKEN, { hasReferral: false });

    expect(result).toEqual([]);
  });

  it("returns all when called with no arguments", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications(ANNUAL_TOKEN);

    expect(result).toEqual([]);
  });

  it("returns all when called with undefined", async () => {
    drizzleSelectQueue.push([]);

    const result = await getApplications(ANNUAL_TOKEN, undefined);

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

it("applies name/email search before fetching while retaining tenant/year/referral filters and row shape", async () => {
  resetDrizzleMock();
  const row = {
    application: { id: "app-1", status: "pending" },
    profile: { id: "p", name: "José Longname", email: "private@example.com", phone: null },
    referred_by: null,
  };
  drizzleSelectQueue.push([row]);
  const result = await getApplications(ANNUAL_TOKEN, {
    search: "  Jo%_  ",
    status: "pending",
    virginBurner: true,
    hasReferral: true,
  });
  const { dbAdmin } = await import("@playa-os/db/client");
  const chain = vi.mocked(dbAdmin.select).mock.results.at(-1)?.value as { where: ReturnType<typeof vi.fn> };
  const query = new PgDialect().sqlToQuery(chain.where.mock.calls[0][0]);
  expect(query.sql).toContain("word_similarity");
  expect(query.sql).toContain('"profiles"."email" ilike');
  expect(query.sql).toContain('"applications"."org_id"');
  expect(query.sql).toContain('"applications"."year"');
  expect(query.sql).toContain('"applications"."referred_by_user_id" is not null');
  expect(query.params).toContain("pending");
  expect(query.params).toContain(false);
  expect(query.params).toContain("%Jo\\%\\_%");
  expect(result).toEqual([{ ...row.application, profile: row.profile, referred_by: null }]);
});
