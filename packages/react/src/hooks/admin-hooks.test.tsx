import type { ReactNode } from "react";

import type { MemberCreatePayload, MemberUpdatePayload } from "@playaos/api-client";
import { type ApiClientError, createClient } from "@playaos/api-client";
import { QueryClient } from "@tanstack/react-query";
import { renderHook, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { PlayaOSProvider } from "../provider.js";
import { keys } from "../query-keys.js";
import { useApplicationStatusTransition } from "./use-application-status-transition.js";
import { useCreateMember } from "./use-create-member.js";
import { useDeactivateMember } from "./use-deactivate-member.js";
import { useUpdateMember } from "./use-update-member.js";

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
  return new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
}

describe("useApplicationStatusTransition", () => {
  it("transitions an application and invalidates applications listings", async () => {
    const client = makeClient();
    const transitionSpy = vi
      .spyOn(client.admin.applications, "transition")
      .mockResolvedValue({ applicationId: "a1", status: "approved" });
    const qc = makeQC();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    const { result } = renderHook(() => useApplicationStatusTransition({ accessToken: "jwt.value" }), {
      wrapper: makeWrapper(client, qc),
    });

    await result.current.mutateAsync({ applicationId: "a1", to: "approved" });

    await waitFor(() => expect(result.current.isSuccess).toBeTruthy());
    expect(result.current.data).toEqual({ applicationId: "a1", status: "approved" });
    expect(transitionSpy).toHaveBeenCalledWith("a1", { to: "approved" }, { accessToken: "jwt.value" });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: keys.applications.all() });
  });

  it("forwards rejectionReason when provided", async () => {
    const client = makeClient();
    const transitionSpy = vi
      .spyOn(client.admin.applications, "transition")
      .mockResolvedValue({ applicationId: "a1", status: "rejected" });
    const qc = makeQC();

    const { result } = renderHook(() => useApplicationStatusTransition({ accessToken: "jwt.value" }), {
      wrapper: makeWrapper(client, qc),
    });

    await result.current.mutateAsync({ applicationId: "a1", to: "rejected", rejectionReason: "Not a fit" });

    expect(transitionSpy).toHaveBeenCalledWith(
      "a1",
      { to: "rejected", rejectionReason: "Not a fit" },
      { accessToken: "jwt.value" },
    );
  });

  it("surfaces ApiClientError on failure", async () => {
    const client = makeClient();
    const err = new Error("Forbidden") as ApiClientError;
    vi.spyOn(client.admin.applications, "transition").mockRejectedValue(err);
    const qc = makeQC();

    const { result } = renderHook(() => useApplicationStatusTransition(), { wrapper: makeWrapper(client, qc) });

    await expect(result.current.mutateAsync({ applicationId: "a1", to: "approved" })).rejects.toBe(err);
    await waitFor(() => expect(result.current.isError).toBeTruthy());
    expect(result.current.error).toBe(err);
  });
});

describe("useCreateMember", () => {
  const PAYLOAD: MemberCreatePayload = {
    firstName: "Alice",
    lastName: "Smith",
    email: "alice@example.com",
    role: "member",
  };

  it("creates a member and invalidates members listings", async () => {
    const client = makeClient();
    const createSpy = vi.spyOn(client.admin.members, "create").mockResolvedValue({ profileId: "p1" });
    const qc = makeQC();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    const { result } = renderHook(() => useCreateMember({ accessToken: "jwt.value" }), {
      wrapper: makeWrapper(client, qc),
    });

    await result.current.mutateAsync(PAYLOAD);

    await waitFor(() => expect(result.current.isSuccess).toBeTruthy());
    expect(result.current.data).toEqual({ profileId: "p1" });
    expect(createSpy).toHaveBeenCalledWith(PAYLOAD, { accessToken: "jwt.value" });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: keys.members.all() });
  });

  it("surfaces ApiClientError on failure", async () => {
    const client = makeClient();
    const err = new Error("Email already exists") as ApiClientError;
    vi.spyOn(client.admin.members, "create").mockRejectedValue(err);
    const qc = makeQC();

    const { result } = renderHook(() => useCreateMember(), { wrapper: makeWrapper(client, qc) });

    await expect(result.current.mutateAsync(PAYLOAD)).rejects.toBe(err);
    await waitFor(() => expect(result.current.isError).toBeTruthy());
    expect(result.current.error).toBe(err);
  });
});

describe("useUpdateMember", () => {
  const PATCH: MemberUpdatePayload = { firstName: "Alicia", phone: "5551234567" };

  it("updates a member and invalidates members listings", async () => {
    const client = makeClient();
    const updateSpy = vi.spyOn(client.admin.members, "update").mockResolvedValue({ profileId: "p1" });
    const qc = makeQC();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    const { result } = renderHook(() => useUpdateMember({ accessToken: "jwt.value" }), {
      wrapper: makeWrapper(client, qc),
    });

    await result.current.mutateAsync({ memberId: "p1", patch: PATCH });

    await waitFor(() => expect(result.current.isSuccess).toBeTruthy());
    expect(result.current.data).toEqual({ profileId: "p1" });
    expect(updateSpy).toHaveBeenCalledWith("p1", PATCH, { accessToken: "jwt.value" });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: keys.members.all() });
  });

  it("surfaces ApiClientError on failure", async () => {
    const client = makeClient();
    const err = new Error("Not found") as ApiClientError;
    vi.spyOn(client.admin.members, "update").mockRejectedValue(err);
    const qc = makeQC();

    const { result } = renderHook(() => useUpdateMember(), { wrapper: makeWrapper(client, qc) });

    await expect(result.current.mutateAsync({ memberId: "p1", patch: PATCH })).rejects.toBe(err);
    await waitFor(() => expect(result.current.isError).toBeTruthy());
    expect(result.current.error).toBe(err);
  });
});

describe("useDeactivateMember", () => {
  it("deactivates a member and invalidates members listings", async () => {
    const client = makeClient();
    const deactivateSpy = vi
      .spyOn(client.admin.members, "deactivate")
      .mockResolvedValue({ profileId: "p1", status: "inactive" });
    const qc = makeQC();
    const invalidateSpy = vi.spyOn(qc, "invalidateQueries");

    const { result } = renderHook(() => useDeactivateMember({ accessToken: "jwt.value" }), {
      wrapper: makeWrapper(client, qc),
    });

    await result.current.mutateAsync("p1");

    await waitFor(() => expect(result.current.isSuccess).toBeTruthy());
    expect(result.current.data).toEqual({ profileId: "p1", status: "inactive" });
    expect(deactivateSpy).toHaveBeenCalledWith("p1", { accessToken: "jwt.value" });
    expect(invalidateSpy).toHaveBeenCalledWith({ queryKey: keys.members.all() });
  });

  it("surfaces ApiClientError on failure", async () => {
    const client = makeClient();
    const err = new Error("Forbidden") as ApiClientError;
    vi.spyOn(client.admin.members, "deactivate").mockRejectedValue(err);
    const qc = makeQC();

    const { result } = renderHook(() => useDeactivateMember(), { wrapper: makeWrapper(client, qc) });

    await expect(result.current.mutateAsync("p1")).rejects.toBe(err);
    await waitFor(() => expect(result.current.isError).toBeTruthy());
    expect(result.current.error).toBe(err);
  });
});
