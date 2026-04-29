import type { ReactNode } from "react";

import type { Application, DuesStatus, Member, OrgConfig, Shift } from "@playaos/api-client";
import { type ApiClientError, createClient } from "@playaos/api-client";
import { QueryClient } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PlayaOSProvider } from "../provider.js";
import { useApplications } from "./use-applications.js";
import { useDues } from "./use-dues.js";
import { useMember, useMembers } from "./use-members.js";
import { useOrg } from "./use-org.js";
import { useShifts } from "./use-shifts.js";

const MEMBER: Member = {
  id: "m1",
  firstName: "Alice",
  lastName: "Smith",
  name: "Alice Smith",
  email: "alice@example.com",
  role: "member",
  status: "active",
  orgId: "org1",
  createdAt: "2024-01-01T00:00:00Z",
};

const APPLICATION: Application = {
  id: "a1",
  userId: "m1",
  orgId: "org1",
  status: "pending",
  year: 2026,
  createdAt: "2024-01-01T00:00:00Z",
  updatedAt: "2024-01-01T00:00:00Z",
};

const DUES: DuesStatus = {
  userId: "m1",
  year: 2026,
  paymentStatus: "paid",
  amountOwed: "100.00",
  amountPaid: "100.00",
  balance: "0.00",
};

const SHIFT: Shift = {
  id: "s1",
  orgId: "org1",
  shiftDate: "2026-08-28",
  year: 2026,
  startTime: "08:00",
  endTime: "16:00",
  maxSlots: 10,
  isPublished: true,
  shiftType: { id: "st1", name: "Gate", description: null },
  shiftSignups: [],
};

const ORG: OrgConfig = {
  id: "org1",
  name: "Test Camp",
  slug: "test-camp",
  preset: null,
  customDomain: null,
  settings: null,
  features: null,
  plan: "free",
  logoUrl: null,
};

function makeWrapper(client: ReturnType<typeof createClient>, qc: QueryClient) {
  return ({ children }: { children: ReactNode }) => (
    <PlayaOSProvider client={client} queryClient={qc}>
      {children}
    </PlayaOSProvider>
  );
}

function makeClient() {
  return createClient({ baseUrl: "https://test.playaos.app", apiKey: "pk_live_test" });
}

function makeQC() {
  return new QueryClient({ defaultOptions: { queries: { retry: false } } });
}

describe("useMembers", () => {
  it("returns members on success", async () => {
    const client = makeClient();
    vi.spyOn(client.members, "list").mockResolvedValue([MEMBER]);
    const qc = makeQC();

    const { result } = renderHook(() => useMembers(), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([MEMBER]);
  });

  it("surfaces error on failure", async () => {
    const client = makeClient();
    const err = new Error("Unauthorized") as ApiClientError;
    vi.spyOn(client.members, "list").mockRejectedValue(err);
    const qc = makeQC();

    const { result } = renderHook(() => useMembers(), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBe(err);
  });

  it("refetches when params change", async () => {
    const client = makeClient();
    const listSpy = vi.spyOn(client.members, "list").mockResolvedValue([MEMBER]);
    const qc = makeQC();
    let role: "member" | "admin" = "member";

    const { rerender } = renderHook(() => useMembers({ role }), { wrapper: makeWrapper(client, qc) });
    await waitFor(() => expect(listSpy).toHaveBeenCalledTimes(1));

    role = "admin";
    rerender();
    await waitFor(() => expect(listSpy).toHaveBeenCalledTimes(2));
    expect(listSpy).toHaveBeenLastCalledWith({ role: "admin" });
  });
});

describe("useMember", () => {
  it("returns a single member", async () => {
    const client = makeClient();
    vi.spyOn(client.members, "get").mockResolvedValue(MEMBER);
    const qc = makeQC();

    const { result } = renderHook(() => useMember("m1"), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(MEMBER);
  });

  it("does not fetch when id is empty", async () => {
    const client = makeClient();
    const getSpy = vi.spyOn(client.members, "get").mockResolvedValue(MEMBER);
    const qc = makeQC();

    const { result } = renderHook(() => useMember(""), { wrapper: makeWrapper(client, qc) });

    // enabled:false means the query stays in "pending" state — assert synchronously after mount
    await waitFor(() => expect(result.current.fetchStatus).toBe("idle"));
    expect(getSpy).not.toHaveBeenCalled();
  });
});

describe("useApplications", () => {
  it("returns applications on success", async () => {
    const client = makeClient();
    vi.spyOn(client.applications, "list").mockResolvedValue([APPLICATION]);
    const qc = makeQC();

    const { result } = renderHook(() => useApplications(), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([APPLICATION]);
  });

  it("surfaces error on failure", async () => {
    const client = makeClient();
    vi.spyOn(client.applications, "list").mockRejectedValue(new Error("Server error"));
    const qc = makeQC();

    const { result } = renderHook(() => useApplications(), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});

describe("useDues", () => {
  it("returns dues on success", async () => {
    const client = makeClient();
    vi.spyOn(client.dues, "list").mockResolvedValue([DUES]);
    const qc = makeQC();

    const { result } = renderHook(() => useDues(), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([DUES]);
  });
});

describe("useShifts", () => {
  it("returns shifts on success", async () => {
    const client = makeClient();
    vi.spyOn(client.shifts, "list").mockResolvedValue([SHIFT]);
    const qc = makeQC();

    const { result } = renderHook(() => useShifts(), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([SHIFT]);
  });
});

describe("useOrg", () => {
  it("returns org config on success", async () => {
    const client = makeClient();
    vi.spyOn(client.org, "get").mockResolvedValue(ORG);
    const qc = makeQC();

    const { result } = renderHook(() => useOrg(), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual(ORG);
  });

  it("surfaces error on failure", async () => {
    const client = makeClient();
    vi.spyOn(client.org, "get").mockRejectedValue(new Error("Not found"));
    const qc = makeQC();

    const { result } = renderHook(() => useOrg(), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(result.current.isError).toBe(true));
  });
});
