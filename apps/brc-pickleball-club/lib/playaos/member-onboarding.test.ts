import * as Sentry from "@sentry/nextjs";
import { createClient } from "@playaos/api-client";
import { afterEach, expect, it, vi } from "vitest";
import type { BrcMemberContext } from "./member-context";
import { memberOnboardingActions, readMemberOnboarding, renderedScope } from "./member-onboarding";
vi.mock("@sentry/nextjs", () => ({ captureException: vi.fn() }));

const profileId = "11111111-1111-4111-8111-111111111111";
const shelterId = "22222222-2222-4222-8222-222222222222";
const eventA = "33333333-3333-4333-8333-333333333333";
const eventB = "44444444-4444-4444-8444-444444444444";
const ANNUAL = { eventId: null };
/** The scope a page rendered: the annual 2027 snapshot unless a test says otherwise. */
const RENDERED_2027 = { year: 2027 };
const STALE = { success: false, error: "This page is out of date. Reload and try again." };
function bootstrapFor(url: string) {
  const params = new URL(url).searchParams;
  const year = Number(params.get("year"));
  const eventId = params.get("eventId");
  return { year, eventId, gates: { year, eventId }, profile: { id: profileId }, unsignedDocuments: [] };
}
function setup(rendered: unknown = RENDERED_2027) {
  const requests: { url: string; init?: RequestInit }[] = [];
  const request = vi.fn(async (url: string, init?: RequestInit) => {
    requests.push({ url, init });
    if (url.endsWith("/org")) return Response.json({ id: "camp", configuredActiveCampYear: 2027 });
    if (url.includes("/members/me/bootstrap")) return Response.json(bootstrapFor(url));
    if (url.endsWith("/members/me/onboarding")) {
      const body = JSON.parse(String(init?.body));
      return Response.json({ profileId, year: body.onboardingPasswordDone ? null : 2027 });
    }
    if (url.endsWith("/members/me/shelters")) return Response.json({ shelterId, shareUrl: null });
    return Response.json({ error: "Unavailable" }, { status: 503 });
  });
  vi.stubGlobal("fetch", request);
  const client = createClient({ baseUrl: "https://api.example.test", apiKey: "pk_test" }).withMember("verified-token");
  const ctx = { claims: { profileId, orgId: "camp" }, client } as BrcMemberContext;
  return { ctx, actions: memberOnboardingActions(ctx, undefined, rendered), requests, request };
}
afterEach(() => vi.unstubAllGlobals());
it("uses bound self routes and the rendered year for attendance, accepts account profile-only receipt", async () => {
  const { actions, requests } = setup();
  expect(await actions.setAttendanceResponse("attending")).toEqual({ success: true, data: undefined });
  expect(await actions.acknowledgeAccount()).toEqual({ success: true, data: undefined });
  const writes = requests.filter(({ url }) => url.endsWith("/members/me/onboarding"));
  expect(writes.map(({ init }) => JSON.parse(String(init?.body)))).toEqual([
    { attendanceResponse: "attending", year: 2027 },
    { onboardingPasswordDone: true, year: 2027 },
  ]);
  expect(
    writes.every(({ init }) => new Headers(init?.headers).get("X-PlayaOS-Member-Token") === "verified-token"),
  ).toBe(true);
});
it("creates and completes a shelter in one atomic self request, never a second mark write", async () => {
  const { actions, requests } = setup();
  expect(
    await actions.shelter.createShelterAndMarkWizardDone({ name: "Home", shelter_type: "tent", max_occupants: 2 }),
  ).toEqual({ success: true, data: { shareUrl: null } });
  const writes = requests.filter(({ init }) => init?.method === "POST" || init?.method === "PATCH");
  expect(writes).toHaveLength(1);
  expect(writes[0].url).toContain("/members/me/shelters");
  expect(JSON.parse(String(writes[0].init?.body))).toEqual({
    year: 2027,
    shelterType: "tent",
    name: "Home",
    maxOccupants: 2,
    completeWizard: true,
  });
});
it("rejects injected owner/year fields before any mutation", async () => {
  const { actions, requests } = setup();
  const input = { name: "Home", shelter_type: "tent", max_occupants: 2, year: 2026, ownerUserId: "other" };
  expect((await actions.shelter.createShelterAndMarkWizardDone(input)).success).toBe(false);
  expect(requests).toHaveLength(0);
});
it("does not turn search failures into empty results or bootstrap failures into success", async () => {
  const { actions, ctx } = setup();
  await expect(actions.shelter.searchMembers("Taylor")).rejects.toThrow();
  await expect(actions.shelter.searchShelters("Home")).rejects.toThrow();
  vi.spyOn(ctx.client.members, "bootstrap").mockRejectedValue(new Error("Unavailable"));
  await expect(readMemberOnboarding(ctx)).rejects.toThrow();
});
it("blocks foreign camp context before a self write", async () => {
  const { ctx, requests } = setup();
  const actions = memberOnboardingActions({ ...ctx, claims: { ...ctx.claims, orgId: "foreign" } }, undefined, RENDERED_2027);
  expect((await actions.setAttendanceResponse("attending")).success).toBe(false);
  expect(requests.some(({ url }) => url.endsWith("/members/me/onboarding"))).toBe(false);
});

it("projects member-safe discovery using confirmed occupancy, excludes pending and declined", async () => {
  const { ctx } = setup();
  vi.spyOn(ctx.client.shelters, "memberPage").mockResolvedValue({
    currentAssignment: null,
    pendingInvites: [],
    availableShelters: [
      {
        id: shelterId,
        name: "Home",
        shelterType: "tent",
        maxOccupants: 3,
        rvLengthFt: null,
        rvAmperage: null,
        shelterLengthFt: null,
        shelterWidthFt: null,
        shelterHeightFt: null,
        needsPower: null,
        needsPumping: null,
        shelterDescription: null,
        members: [
          { id: profileId, name: "Owner", isOwner: true, assignmentId: "owner", status: "confirmed" },
          { id: "pending", name: "Pending", isOwner: false, assignmentId: "pending", status: "pending" },
          { id: "declined", name: "Declined", isOwner: false, assignmentId: "declined", status: "declined" },
        ],
      },
    ],
  });
  const result = await memberOnboardingActions(ctx, undefined, RENDERED_2027).shelter.searchShelters("home");
  expect(result).toEqual([
    { id: shelterId, name: "Home", shelter_type: "tent", owner_name: "Owner", current_occupants: 1 },
  ]);
  expect(ctx.client.shelters.memberPage).toHaveBeenCalledWith({ year: 2027 });
});
it("rejects mismatched bootstrap identity/year and incomplete discovery projections", async () => {
  const { ctx } = setup();
  const foreign = vi.spyOn(ctx.client.members, "bootstrap").mockResolvedValue({
    year: 2027,
    profile: { id: "foreign" },
    gates: { year: 2027 },
  } as Awaited<ReturnType<typeof ctx.client.members.bootstrap>>);
  await expect(readMemberOnboarding(ctx)).rejects.toThrow("does not match");
  foreign.mockRestore();
  vi.spyOn(ctx.client.shelters, "memberPage").mockResolvedValue({ availableShelters: [{ id: shelterId }] } as Awaited<
    ReturnType<typeof ctx.client.shelters.memberPage>
  >);
  await expect(memberOnboardingActions(ctx, undefined, RENDERED_2027).shelter.searchShelters("home")).rejects.toThrow(
    "unavailable",
  );
});

it("rechecks the rendered scope's pending documents before signing a stale dialog", async () => {
  const { ctx } = setup({ year: 2028 });
  vi.spyOn(ctx.client.org, "get").mockResolvedValue({ id: "camp", configuredActiveCampYear: 2028 } as Awaited<
    ReturnType<typeof ctx.client.org.get>
  >);
  const bootstrap = vi.spyOn(ctx.client.members, "bootstrap").mockResolvedValue({
    year: 2028,
    gates: { year: 2028 },
    profile: { id: profileId },
    unsignedDocuments: [],
  } as unknown as Awaited<ReturnType<typeof ctx.client.members.bootstrap>>);
  const sign = vi.spyOn(ctx.client.documents, "sign");
  const actions = memberOnboardingActions(ctx, undefined, { year: 2028 });
  expect((await actions.signDocument(shelterId, "data:image/png;base64,test", "Test Member", ANNUAL)).success).toBe(false);
  expect(bootstrap).toHaveBeenCalledOnce();
  expect(sign).not.toHaveBeenCalled();
  bootstrap.mockResolvedValue({
    year: 2027,
    gates: { year: 2027 },
    profile: { id: profileId },
    unsignedDocuments: [{ id: shelterId }],
  } as unknown as Awaited<ReturnType<typeof ctx.client.members.bootstrap>>);
  // The rendered year no longer resolves to itself: the page is stale.
  expect(await actions.signDocument(shelterId, "data:image/png;base64,test", "Test Member", ANNUAL)).toEqual(STALE);
  expect(sign).not.toHaveBeenCalled();
  bootstrap.mockResolvedValue({
    year: 2028,
    gates: { year: 2028 },
    profile: { id: profileId },
    unsignedDocuments: [{ id: shelterId }],
  } as unknown as Awaited<ReturnType<typeof ctx.client.members.bootstrap>>);
  sign.mockResolvedValue({ id: "receipt" } as Awaited<ReturnType<typeof ctx.client.documents.sign>>);
  expect(await actions.signDocument(shelterId, "data:image/png;base64,test", "Test Member", ANNUAL)).toEqual({
    success: true,
    data: { signatureId: "receipt" },
  });
  // The bootstrap read no event, so the signature is annual.
  expect(sign.mock.calls.at(-1)?.[1]).not.toHaveProperty("eventId");
  // On an event, the signature is for the event the member's rendered snapshot showed.
  bootstrap.mockResolvedValue({
    year: 2028,
    eventId: eventA,
    gates: { year: 2028, eventId: eventA },
    profile: { id: profileId },
    unsignedDocuments: [{ id: shelterId }],
  } as unknown as Awaited<ReturnType<typeof ctx.client.members.bootstrap>>);
  const eventActions = memberOnboardingActions(ctx, undefined, { year: 2028, eventId: eventA });
  await eventActions.signDocument(shelterId, "data:image/png;base64,test", "Test Member", { eventId: eventA });
  expect(sign).toHaveBeenLastCalledWith(shelterId, expect.objectContaining({ eventId: eventA, strict: true }));
  // A dialog for another event than the page rendered is stale.
  expect(await eventActions.signDocument(shelterId, "data:image/png;base64,test", "Test Member", ANNUAL)).toEqual(STALE);
});

it("refuses to sign once the rendered event no longer resolves to itself", async () => {
  const { ctx } = setup();
  vi.spyOn(ctx.client.org, "get").mockResolvedValue({ id: "camp", configuredActiveCampYear: 2028 } as Awaited<
    ReturnType<typeof ctx.client.org.get>
  >);
  vi.spyOn(ctx.client.members, "bootstrap").mockResolvedValue({
    year: 2028,
    eventId: eventB,
    gates: { year: 2028, eventId: eventB },
    profile: { id: profileId },
    unsignedDocuments: [{ id: shelterId }],
  } as unknown as Awaited<ReturnType<typeof ctx.client.members.bootstrap>>);
  const sign = vi
    .spyOn(ctx.client.documents, "sign")
    .mockResolvedValue({ id: "receipt" } as Awaited<ReturnType<typeof ctx.client.documents.sign>>);

  const result = await memberOnboardingActions(ctx, undefined, { year: 2028, eventId: eventA }).signDocument(
    shelterId,
    "data:image/png;base64,test",
    "Test Member",
    { eventId: eventA },
  );

  expect(result).toEqual(STALE);
  expect(sign).not.toHaveBeenCalled();
});

it("refuses a malformed rendered event id before any read", async () => {
  const { ctx } = setup();
  const bootstrap = vi.spyOn(ctx.client.members, "bootstrap");
  const result = await memberOnboardingActions(ctx, undefined, RENDERED_2027).signDocument(
    shelterId,
    "data:image/png;base64,test",
    "Test Member",
    { eventId: "not-a-uuid" },
  );
  expect(result.success).toBe(false);
  expect(bootstrap).not.toHaveBeenCalled();
});

it("rejects an old shelter selection after rollover and only joins a currently discoverable target", async () => {
  const { ctx } = setup();
  vi.spyOn(ctx.client.org, "get").mockResolvedValue({ id: "camp", configuredActiveCampYear: 2028 } as Awaited<
    ReturnType<typeof ctx.client.org.get>
  >);
  const page = vi
    .spyOn(ctx.client.shelters, "memberPage")
    .mockResolvedValue({ availableShelters: [], currentAssignment: null, pendingInvites: [] });
  const join = vi.spyOn(ctx.client.shelters, "requestJoin").mockResolvedValue({ id: "join" });
  const actions = memberOnboardingActions(ctx, undefined, { year: 2028 });
  expect((await actions.shelter.requestJoinShelter(shelterId)).success).toBe(false);
  expect(page).toHaveBeenCalledWith({ year: 2028 });
  expect(join).not.toHaveBeenCalled();
  page.mockResolvedValue({
    availableShelters: [{ id: shelterId }],
    currentAssignment: null,
    pendingInvites: [],
  } as unknown as Awaited<ReturnType<typeof ctx.client.shelters.memberPage>>);
  expect((await actions.shelter.requestJoinShelter(shelterId)).success).toBe(true);
  expect(join).toHaveBeenCalledWith(shelterId, { year: 2028 });
});

it("requires current-year owned shelter and current-year payer requests before resolving", async () => {
  const { ctx } = setup();
  vi.spyOn(ctx.client.org, "get").mockResolvedValue({ id: "camp", configuredActiveCampYear: 2028 } as Awaited<
    ReturnType<typeof ctx.client.org.get>
  >);
  const page = vi
    .spyOn(ctx.client.shelters, "memberPage")
    .mockResolvedValue({ availableShelters: [], currentAssignment: null, pendingInvites: [] });
  const pending = vi.spyOn(ctx.client.shelters, "pendingPayerRequests").mockResolvedValue({ data: [] });
  const resolve = vi.spyOn(ctx.client.shelters, "resolvePayerRequests").mockResolvedValue({ success: true });
  const decisions = [{ assignmentId: profileId, approved: true }];
  const actions = memberOnboardingActions(ctx, undefined, { year: 2028 });
  expect((await actions.shelter.resolvePendingPayerRequests(shelterId, decisions)).success).toBe(false);
  expect(resolve).not.toHaveBeenCalled();
  page.mockResolvedValue({
    availableShelters: [{ id: shelterId, members: [{ id: profileId, isOwner: true }] }],
    currentAssignment: null,
    pendingInvites: [],
  } as unknown as Awaited<ReturnType<typeof ctx.client.shelters.memberPage>>);
  expect((await actions.shelter.resolvePendingPayerRequests(shelterId, decisions)).success).toBe(false);
  expect(resolve).not.toHaveBeenCalled();
  pending.mockResolvedValue({ data: [{ assignmentId: profileId, userId: "requester", name: "Requester" }] });
  expect((await actions.shelter.resolvePendingPayerRequests(shelterId, decisions)).success).toBe(true);
  expect(page).toHaveBeenLastCalledWith({ year: 2028 });
  expect(pending).toHaveBeenLastCalledWith({ year: 2028 });
  expect(resolve).toHaveBeenCalledWith({ shelterId, decisions, year: 2028 });
});

it("reports unexpected adapter failures without reporting ordinary validation errors", async () => {
  const { ctx, actions } = setup();
  vi.mocked(Sentry.captureException).mockClear();
  const failure = new Error("Upstream unavailable");
  vi.spyOn(ctx.client.members, "updateOnboarding").mockRejectedValue(failure);
  expect((await actions.setAttendanceResponse("attending")).success).toBe(false);
  expect(Sentry.captureException).toHaveBeenCalledExactlyOnceWith(failure, {
    tags: { kind: "playaos", op: "member-onboarding" },
  });
  vi.mocked(Sentry.captureException).mockClear();
  expect(
    (
      await actions.shelter.createShelterAndMarkWizardDone({
        name: "Home",
        shelter_type: "unsupported",
        max_occupants: 2,
      })
    ).success,
  ).toBe(false);
  expect(Sentry.captureException).not.toHaveBeenCalled();
});

it.each([9, 51])("rejects RV length %s with useful validation feedback before API writes", async (length) => {
  const { actions, requests } = setup();
  expect(
    await actions.shelter.createRvShelterAndMarkWizardDone({
      name: "Home",
      rv_length_ft: length,
      rv_amperage: 30,
      max_occupants: 2,
      rv_dues_payer_user_id: null,
      mate_user_ids: [],
    }),
  ).toEqual({ success: false, error: "RV length must be a whole number between 10 and 50 feet." });
  expect(requests).toHaveLength(0);
});
it.each([10, 50])("accepts boundary RV length %s and preserves atomic completion", async (length) => {
  const { actions, requests } = setup();
  expect(
    (
      await actions.shelter.createRvShelterAndMarkWizardDone({
        name: "Home",
        rv_length_ft: length,
        rv_amperage: 30,
        max_occupants: 2,
        rv_dues_payer_user_id: null,
        mate_user_ids: [],
      })
    ).success,
  ).toBe(true);
  const writes = requests.filter(({ init }) => init?.method === "POST");
  expect(writes).toHaveLength(1);
  expect(JSON.parse(String(writes[0].init?.body))).toMatchObject({
    rvLengthFt: length,
    completeWizard: true,
    year: 2027,
  });
});

it("passes server-provided request audit through the bound signing transport", async () => {
  const { ctx, requests, request } = setup();
  vi.spyOn(ctx.client.members, "bootstrap").mockResolvedValue({
    year: 2027,
    gates: { year: 2027 },
    profile: { id: profileId },
    unsignedDocuments: [{ id: shelterId }],
  } as unknown as Awaited<ReturnType<typeof ctx.client.members.bootstrap>>);
  request.mockImplementation(async (url: string, init?: RequestInit) => {
    requests.push({ url, init });
    if (url.endsWith("/org")) return Response.json({ id: "camp", configuredActiveCampYear: 2027 });
    return Response.json({ id: "receipt" });
  });
  const audit = { ipAddress: "203.0.113.4", userAgent: "Browser" };
  expect(
    (
      await memberOnboardingActions(ctx, audit, RENDERED_2027).signDocument(
        shelterId,
        "data:image/png;base64,test",
        "Member",
        ANNUAL,
      )
    ).success,
  ).toBe(true);
  const write = requests.find(({ url }) => url.endsWith(`/members/documents/${shelterId}/sign`));
  expect(write).toBeDefined();
  expect(JSON.parse(String(write?.init?.body))).toMatchObject({ audit, strict: true });
  expect(new Headers(write?.init?.headers).get("X-PlayaOS-Member-Token")).toBe("verified-token");
});

it("leaves unasked dietary and shirt size out of the onboarding write", async () => {
  const { actions, requests } = setup();
  const result = await actions.updateRequiredFields({
    first_name: "Pat",
    last_name: "Player",
    phone: "555",
    emergency_contact_name: "Friend",
    emergency_contact_phone: "556",
    transport_mode: "rv",
  });
  expect(result).toEqual({ success: true, data: undefined });
  const body = JSON.parse(String(requests.find(({ url }) => url.endsWith("/members/me/onboarding"))?.init?.body));
  expect(body).not.toHaveProperty("dietaryRestrictions");
  expect(body).not.toHaveProperty("tshirtSize");
});

it("reads the selected event's snapshot, held to the event's own year (playa-0i3qp.11.109)", async () => {
  const { ctx } = setup();
  const org = vi.spyOn(ctx.client.org, "get");
  const bootstrap = vi.spyOn(ctx.client.members, "bootstrap").mockResolvedValue({
    year: 2028,
    gates: { year: 2028 },
    profile: { id: profileId },
  } as unknown as Awaited<ReturnType<typeof ctx.client.members.bootstrap>>);
  await expect(readMemberOnboarding(ctx, { eventId: eventA })).resolves.toMatchObject({ year: 2028 });
  expect(bootstrap).toHaveBeenCalledWith({ eventId: eventA });
  expect(org).not.toHaveBeenCalled();
  bootstrap.mockResolvedValue({
    year: 2028,
    gates: { year: 2027 },
    profile: { id: profileId },
  } as unknown as Awaited<ReturnType<typeof ctx.client.members.bootstrap>>);
  await expect(readMemberOnboarding(ctx, { eventId: eventA })).rejects.toThrow("does not match");
});

it("writes the selected event's gates to that event (playa-0i3qp.11.109)", async () => {
  const { ctx, requests } = setup();
  vi.spyOn(ctx.client.members, "bootstrap").mockResolvedValue({
    year: 2027,
    eventId: eventA,
    gates: { year: 2027, eventId: eventA },
    profile: { id: profileId },
  } as unknown as Awaited<ReturnType<typeof ctx.client.members.bootstrap>>);
  const result = await memberOnboardingActions(ctx, undefined, { year: 2027, eventId: eventA }).setAttendanceResponse(
    "attending",
  );
  expect(result.success).toBe(true);
  const write = requests.find((r) => r.url.endsWith("/members/me/onboarding"));
  expect(JSON.parse(String(write?.init?.body))).toEqual({ attendanceResponse: "attending", year: 2027, eventId: eventA });
  expect(ctx.client.members.bootstrap).toHaveBeenCalledWith({ eventId: eventA, year: 2027 });
});

it("writes under the event the page rendered, not the event another tab selected since", async () => {
  // Cookie says event B now; the form rendered event A, so every write and read goes to A.
  const { ctx, requests } = setup({ year: 2027, eventId: eventA });
  const page = vi
    .spyOn(ctx.client.shelters, "memberPage")
    .mockResolvedValue({ availableShelters: [], currentAssignment: null, pendingInvites: [] });
  const actions = memberOnboardingActions(ctx, undefined, { year: 2027, eventId: eventA });
  expect((await actions.setAttendanceResponse("attending")).success).toBe(true);
  expect((await actions.shelter.markShelterWizardDone()).success).toBe(true);
  await actions.shelter.searchShelters("home");
  const writes = requests.filter((r) => r.url.endsWith("/members/me/onboarding"));
  expect(writes.map((w) => JSON.parse(String(w.init?.body)))).toEqual([
    { attendanceResponse: "attending", year: 2027, eventId: eventA },
    { shelterWizardDone: true, year: 2027, eventId: eventA },
  ]);
  expect(page).toHaveBeenCalledWith({ eventId: eventA, year: 2027 });
  expect(requests.some((r) => r.url.includes(eventB))).toBe(false);
});

it("sends the event, not just its year, when two published events share the year", async () => {
  // A year-only write would be 409 EVENT_REQUIRED with two events in 2027 (playa-0i3qp.11.109).
  const { ctx, requests } = setup({ year: 2027, eventId: eventB });
  vi.spyOn(ctx.client.shelters, "pendingPayerRequests").mockResolvedValue({ data: [] });
  const payer = vi.spyOn(ctx.client.shelters, "requestPayer").mockResolvedValue({ existingShelterId: null });
  const created = vi.spyOn(ctx.client.shelters, "createForMember").mockResolvedValue({ shelterId, shareUrl: null });
  const actions = memberOnboardingActions(ctx, undefined, { year: 2027, eventId: eventB });
  await actions.setAttendanceResponse("attending");
  await actions.shelter.createShelterAndMarkWizardDone({ name: "Home", shelter_type: "tent", max_occupants: 2 });
  await actions.shelter.requestPayerShelter(profileId);
  await actions.shelter.getPendingPayerRequests();
  const write = requests.find((r) => r.url.endsWith("/members/me/onboarding"));
  expect(JSON.parse(String(write?.init?.body))).toMatchObject({ eventId: eventB, year: 2027 });
  expect(created).toHaveBeenCalledWith(expect.objectContaining({ eventId: eventB, year: 2027 }));
  expect(payer).toHaveBeenCalledWith({ payerUserId: profileId, eventId: eventB, year: 2027 });
  expect(ctx.client.shelters.pendingPayerRequests).toHaveBeenCalledWith({ eventId: eventB, year: 2027 });
});

it("refuses a rendered scope that is malformed or no longer this member's to use", async () => {
  const { ctx, requests } = setup();
  expect(await memberOnboardingActions(ctx, undefined, { year: "2027" }).setAttendanceResponse("attending")).toEqual(
    STALE,
  );
  expect(await memberOnboardingActions(ctx, undefined, undefined).setAttendanceResponse("attending")).toEqual(STALE);
  vi.spyOn(ctx.client.members, "bootstrap").mockRejectedValue(
    new (await import("@playaos/api-client")).ApiClientError(404, "NOT_FOUND", "Event not found"),
  );
  expect(
    await memberOnboardingActions(ctx, undefined, { year: 2027, eventId: eventA }).setAttendanceResponse("attending"),
  ).toEqual(STALE);
  expect(requests.some((r) => r.url.endsWith("/members/me/onboarding"))).toBe(false);
});

it("derives the rendered scope from the snapshot", () => {
  expect(renderedScope({ year: 2027, eventId: null } as never)).toEqual({ year: 2027 });
  expect(renderedScope({ year: 2027, eventId: eventA } as never)).toEqual({ year: 2027, eventId: eventA });
});
