import type { ReactNode } from "react";

import type { Application, ApplicationCreatePayload, DuesStatus, Member, OrgConfig, Shift } from "@playaos/api-client";
import { type ApiClientError, createClient } from "@playaos/api-client";
import { QueryClient } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PlayaOSProvider } from "../provider.js";
import { keys } from "../query-keys.js";
import { useActiveWaiver } from "./use-active-waiver.js";
import { useApplicationSubmit } from "./use-application-submit.js";
import { useApplications } from "./use-applications.js";
import { useCommitments } from "./use-commitments.js";
import { useDues } from "./use-dues.js";
import { useMember, useMembers } from "./use-members.js";
import { useOrg } from "./use-org.js";
import { useShifts } from "./use-shifts.js";
import { useSignWaiver } from "./use-sign-waiver.js";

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
  eventId: null,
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
  activeCampYear: 2026,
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
    vi.spyOn(client.members, "list").mockResolvedValue({ data: [MEMBER], nextCursor: null, total: 1 });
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
    const listSpy = vi.spyOn(client.members, "list").mockResolvedValue({ data: [MEMBER], nextCursor: null, total: 1 });
    const qc = makeQC();
    let role: "member" | "admin" = "member";

    const { rerender } = renderHook(() => useMembers({ role }), { wrapper: makeWrapper(client, qc) });
    await waitFor(() => expect(listSpy).toHaveBeenCalledTimes(1));

    role = "admin";
    rerender();
    await waitFor(() => expect(listSpy).toHaveBeenCalledTimes(2));
    expect(listSpy).toHaveBeenLastCalledWith({ role: "admin" });
  });

  it("normalizes params before fetching", async () => {
    const client = makeClient();
    const listSpy = vi.spyOn(client.members, "list").mockResolvedValue({ data: [MEMBER], nextCursor: null, total: 1 });
    const qc = makeQC();
    const params = { role: "admin" as const, ignored: "runtime-extra" };

    renderHook(() => useMembers(params), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(listSpy).toHaveBeenCalledWith({ role: "admin" }));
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
    vi.spyOn(client.applications, "list").mockResolvedValue({ data: [APPLICATION], nextCursor: null });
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

  it("normalizes params before fetching", async () => {
    const client = makeClient();
    const listSpy = vi.spyOn(client.applications, "list").mockResolvedValue({ data: [APPLICATION], nextCursor: null });
    const qc = makeQC();
    const params = { status: "pending" as const, year: 2026, ignored: "runtime-extra" };

    renderHook(() => useApplications(params), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(listSpy).toHaveBeenCalledWith({ status: "pending", year: 2026 }));
  });
});

describe("useDues", () => {
  it("returns dues on success", async () => {
    const client = makeClient();
    vi.spyOn(client.dues, "list").mockResolvedValue({ data: [DUES], nextCursor: null });
    const qc = makeQC();

    const { result } = renderHook(() => useDues(), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([DUES]);
  });

  it("normalizes params before fetching", async () => {
    const client = makeClient();
    const listSpy = vi.spyOn(client.dues, "list").mockResolvedValue({ data: [DUES], nextCursor: null });
    const qc = makeQC();
    const params = { userId: "m1", year: 2026, ignored: "runtime-extra" };

    renderHook(() => useDues(params), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(listSpy).toHaveBeenCalledWith({ userId: "m1", year: 2026 }));
  });
});

describe("useShifts", () => {
  it("returns shifts on success", async () => {
    const client = makeClient();
    vi.spyOn(client.shifts, "list").mockResolvedValue({ data: [SHIFT], nextCursor: null });
    const qc = makeQC();

    const { result } = renderHook(() => useShifts(), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual([SHIFT]);
  });

  it("normalizes params before fetching", async () => {
    const client = makeClient();
    const listSpy = vi.spyOn(client.shifts, "list").mockResolvedValue({ data: [SHIFT], nextCursor: null });
    const qc = makeQC();
    const params = { year: 2026, publishedOnly: true, ignored: "runtime-extra" };

    renderHook(() => useShifts(params), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(listSpy).toHaveBeenCalledWith({ year: 2026, publishedOnly: true }));
  });

  it("forwards the event scope to the client", async () => {
    const client = makeClient();
    const listSpy = vi.spyOn(client.shifts, "list").mockResolvedValue({ data: [SHIFT], nextCursor: null });
    const qc = makeQC();

    renderHook(() => useShifts({ eventId: "event-1", year: 2027 }), { wrapper: makeWrapper(client, qc) });

    await waitFor(() => expect(listSpy).toHaveBeenCalledWith({ year: 2027, eventId: "event-1" }));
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

describe("useApplicationSubmit", () => {
  const PAYLOAD: ApplicationCreatePayload = {
    acknowledged_expectations: true,
    first_name: "Alice",
    last_name: "Smith",
    email: "alice@example.com",
    phone: "5551234567",
    birthday: "1990-01-01",
    hometown: "Reno",
    how_heard: "friend",
    burning_man_before: "no",
    shelter_type: "shiftpod_tent",
    ticket_status: "have_ticket",
    build_available: false,
    strike_available: false,
    about_yourself: "I am writing more than fifty characters about myself for this test.",
    agrees_to_principles: true,
  };

  it("returns applicationId + status on success", async () => {
    const client = makeClient();
    const createSpy = vi
      .spyOn(client.applications, "create")
      .mockResolvedValue({ applicationId: "app-1", status: "pending" });
    const qc = makeQC();

    const { result } = renderHook(() => useApplicationSubmit(), { wrapper: makeWrapper(client, qc) });

    await result.current.mutateAsync(PAYLOAD);

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data).toEqual({ applicationId: "app-1", status: "pending" });
    expect(createSpy).toHaveBeenCalledWith(PAYLOAD, { accessToken: undefined });
  });

  it("forwards accessToken option to client.applications.create", async () => {
    const client = makeClient();
    const createSpy = vi
      .spyOn(client.applications, "create")
      .mockResolvedValue({ applicationId: "app-2", status: "pending" });
    const qc = makeQC();

    const { result } = renderHook(() => useApplicationSubmit({ accessToken: "jwt.value" }), {
      wrapper: makeWrapper(client, qc),
    });
    await result.current.mutateAsync(PAYLOAD);

    expect(createSpy).toHaveBeenCalledWith(PAYLOAD, { accessToken: "jwt.value" });
  });

  it("surfaces ApiClientError on failure", async () => {
    const client = makeClient();
    const err = new Error("First name is required") as ApiClientError;
    vi.spyOn(client.applications, "create").mockRejectedValue(err);
    const qc = makeQC();

    const { result } = renderHook(() => useApplicationSubmit(), { wrapper: makeWrapper(client, qc) });

    await expect(result.current.mutateAsync(PAYLOAD)).rejects.toBe(err);
    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toBe(err);
  });

  it("invalidates cached applications listings on success", async () => {
    const client = makeClient();
    vi.spyOn(client.applications, "create").mockResolvedValue({ applicationId: "app-3", status: "pending" });
    const qc = makeQC();
    qc.setQueryData(keys.applications.list(), [{ id: "old" }]);
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    const { result } = renderHook(() => useApplicationSubmit(), { wrapper: makeWrapper(client, qc) });
    await result.current.mutateAsync(PAYLOAD);

    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: keys.applications.all() });
  });
});

describe("useSignWaiver (playa-0i3qp.11.74)", () => {
  const PAYLOAD = {
    waiverId: "w-1",
    applicationId: "app-1",
    signerName: "Ada",
    signatureImageData: "data:image/png;base64,aGk=",
  };

  it("forwards the signingToken for an anonymous sign", async () => {
    const client = makeClient();
    const sign = vi.spyOn(client.waivers, "sign").mockResolvedValue({ signatureId: "sig-1" });

    const { result } = renderHook(() => useSignWaiver({ signingToken: "tok.sig" }), {
      wrapper: makeWrapper(client, makeQC()),
    });
    await result.current.mutateAsync(PAYLOAD);

    expect(sign).toHaveBeenCalledWith(PAYLOAD, { accessToken: undefined, signingToken: "tok.sig" });
  });
});

describe("event selection on the application-form reads (playa-0i3qp.11.3.20)", () => {
  it("useCommitments forwards eventId and keys the cache by it", async () => {
    const client = makeClient();
    const listSpy = vi.spyOn(client.commitments, "list").mockResolvedValue({ commitments: [] });
    const qc = makeQC();
    const { result } = renderHook(() => useCommitments({ eventId: "ev-1" }), { wrapper: makeWrapper(client, qc) });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(listSpy).toHaveBeenCalledWith(expect.objectContaining({ eventId: "ev-1" }));
    expect(qc.getQueryData(keys.commitments.list("ev-1"))).toEqual([]);
    expect(qc.getQueryData(keys.commitments.list())).toBeUndefined();
  });

  it("useActiveWaiver forwards eventId and keys the cache by it", async () => {
    const client = makeClient();
    const waiver = { id: "w1", version: 1, name: "W", year: 2026, content: { title: "W", sections: [] } };
    const activeSpy = vi.spyOn(client.waivers, "active").mockResolvedValue(waiver as never);
    const qc = makeQC();
    const { result } = renderHook(() => useActiveWaiver("org1", { eventId: "ev-1" }), {
      wrapper: makeWrapper(client, qc),
    });
    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(activeSpy).toHaveBeenCalledWith("org1", expect.objectContaining({ eventId: "ev-1" }));
    expect(qc.getQueryData(keys.waivers.active("org1", "ev-1"))).toEqual(waiver);
    expect(qc.getQueryData(keys.waivers.active("org1"))).toBeUndefined();
  });
});
