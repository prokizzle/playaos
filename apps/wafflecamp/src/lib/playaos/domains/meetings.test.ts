import type { Meeting as ApiMeeting, PlayaOSClient } from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";

import { buildMeetingsDomain } from "./meetings";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const mockedCreateClient = vi.mocked(createClient);

const API_MEETING: ApiMeeting = {
  id: "m1",
  orgId: "org-1",
  year: 2026,
  title: "Kickoff",
  description: null,
  isMandatory: true,
  targetGroup: "all_members",
  isActive: true,
  createdAt: "2026-05-01T00:00:00.000Z",
  dateOptions: [
    {
      id: "opt-1",
      startsAt: "2026-06-01T18:00:00.000Z",
      endsAt: null,
      location: "Zoom",
      rsvps: [{ id: "rsvp-1", userId: "u1", user: { id: "u1", name: "Ada" } }],
    },
  ],
};

function fakeClient(client: {
  list: () => Promise<{ data: ApiMeeting[]; nextCursor: string | null }>;
}): () => PlayaOSClient {
  return () => ({ meetings: client }) as unknown as PlayaOSClient;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("meetings domain — playaos backend (PLA-1354/1355)", () => {
  it("maps the meeting + date options + rsvps to the legacy snake_case shape", async () => {
    const list = vi.fn().mockResolvedValue({ data: [API_MEETING], nextCursor: null });
    const domain = buildMeetingsDomain(fakeClient({ list }), "playaos");

    const rows = await domain.listMeetings({ year: 2026 });

    expect(list).toHaveBeenCalledWith({ year: 2026, limit: 100, cursor: undefined });
    expect(rows[0]).toMatchObject({
      id: "m1",
      is_mandatory: true,
      target_group: "all_members",
      created_at: "2026-05-01T00:00:00.000Z",
    });
    expect(rows[0].date_options[0]).toMatchObject({ starts_at: "2026-06-01T18:00:00.000Z", location: "Zoom" });
    expect(rows[0].date_options[0].rsvps[0].user).toEqual({ id: "u1", name: "Ada" });
  });

  it("lists a selected event's meetings by its id (playa-0i3qp.11.140)", async () => {
    const list = vi.fn().mockResolvedValue({ data: [], nextCursor: null });
    const domain = buildMeetingsDomain(fakeClient({ list }), "playaos");
    const eventId = "11111111-1111-4111-8111-111111111111";

    await domain.listMeetings({ eventId, year: 2031 });

    expect(list).toHaveBeenCalledWith({ eventId, year: 2031, limit: 100, cursor: undefined });
  });

  it("falls back to the id + Unknown when the rsvp profile is missing", async () => {
    const list = vi.fn().mockResolvedValue({
      data: [
        {
          ...API_MEETING,
          dateOptions: [{ ...API_MEETING.dateOptions[0], rsvps: [{ id: "rsvp-2", userId: "u2", user: null }] }],
        },
      ],
      nextCursor: null,
    });
    const domain = buildMeetingsDomain(fakeClient({ list }), "playaos");

    expect((await domain.listMeetings({ year: 2026 }))[0].date_options[0].rsvps[0].user).toEqual({
      id: "u2",
      name: "Unknown",
    });
  });

  it("follows the cursor", async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce({ data: [API_MEETING], nextCursor: "next" })
      .mockResolvedValueOnce({ data: [{ ...API_MEETING, id: "m2" }], nextCursor: null });
    const domain = buildMeetingsDomain(fakeClient({ list }), "playaos");

    const rows = await domain.listMeetings({ year: 2026 });

    expect(rows.map((r) => r.id)).toEqual(["m1", "m2"]);
    expect(list).toHaveBeenNthCalledWith(2, expect.objectContaining({ cursor: "next" }));
  });
});

describe("meetings domain — legacy backend", () => {
  it("reads meetings through Supabase and normalizes the rsvp name", async () => {
    const order = vi.fn().mockResolvedValue({
      data: [
        {
          id: "m1",
          title: "Kickoff",
          is_mandatory: false,
          target_group: "all_members",
          created_at: "2026-05-01T00:00:00.000Z",
          date_options: [
            {
              id: "opt-1",
              starts_at: "2026-06-01T18:00:00.000Z",
              ends_at: null,
              location: "Zoom",
              rsvps: [{ id: "rsvp-1", user: { id: "u1", name: null } }],
            },
          ],
        },
      ],
    });
    mockedCreateClient.mockResolvedValue({
      from: vi.fn(() => ({ select: vi.fn(() => ({ eq: vi.fn(() => ({ eq: vi.fn(() => ({ order })) })) })) })),
    } as never);
    const domain = buildMeetingsDomain(() => ({}) as PlayaOSClient, "legacy");

    const rows = await domain.listMeetings({ year: 2026 });

    expect(rows[0].date_options[0].rsvps[0].user).toEqual({ id: "u1", name: "Unknown" });
  });
});

describe("meeting mutations", () => {
  it("leaves acting identity to the bound API token", async () => {
    const rsvp = vi.fn().mockResolvedValue({});
    const cancelRsvp = vi.fn().mockResolvedValue({});
    const archive = vi.fn().mockResolvedValue({});
    const domain = buildMeetingsDomain(
      () => ({ meetings: { rsvp, cancelRsvp, archive } }) as unknown as PlayaOSClient,
      "playaos",
    );
    await domain.rsvp("meeting-1", "option-1", "legacy-member");
    await domain.cancelRsvp("meeting-1", "legacy-member");
    await domain.archive("meeting-1");
    expect(rsvp).toHaveBeenCalledWith("meeting-1", { dateOptionId: "option-1" });
    expect(cancelRsvp).toHaveBeenCalledWith("meeting-1");
    expect(archive).toHaveBeenCalledWith("meeting-1");
  });

  it("preserves legacy RSVP upsert conflict key and self-scoped cancellation", async () => {
    const upsert = vi.fn().mockResolvedValue({ error: null });
    const lastEq = vi.fn().mockResolvedValue({ error: null });
    const eq = vi.fn().mockReturnValue({ eq: lastEq });
    mockedCreateClient.mockResolvedValue({
      from: vi.fn(() => ({ upsert, delete: () => ({ eq }), update: () => ({ eq: lastEq }) })),
    } as never);
    const domain = buildMeetingsDomain(() => {
      throw new Error("Unexpected API call");
    }, "legacy");
    await domain.rsvp("meeting-1", "option-1", "member-1");
    await domain.cancelRsvp("meeting-1", "member-1");
    expect(upsert).toHaveBeenCalledWith(
      { meeting_id: "meeting-1", date_option_id: "option-1", user_id: "member-1" },
      { onConflict: "meeting_id,user_id" },
    );
    expect(eq).toHaveBeenCalledWith("meeting_id", "meeting-1");
    expect(lastEq).toHaveBeenCalledWith("user_id", "member-1");
  });
});

describe("meeting creation — PlayaOS", () => {
  it("requests API-owned invitations and maps date options without losing optional fields", async () => {
    const create = vi.fn().mockResolvedValue({ id: "meeting-1" });
    const domain = buildMeetingsDomain(() => ({ meetings: { create } }) as unknown as PlayaOSClient, "playaos");
    await expect(
      domain.create(
        {
          title: "Kickoff",
          description: null,
          isMandatory: true,
          targetGroup: "virgin_burners",
          dateOptions: [{ starts_at: "2027-01-01T10:00:00Z", ends_at: "", location: "Zoom" }],
        },
        "legacy-admin",
      ),
    ).resolves.toBe("meeting-1");
    expect(create).toHaveBeenCalledWith({
      title: "Kickoff",
      description: null,
      isMandatory: true,
      targetGroup: "virgin_burners",
      dateOptions: [{ startsAt: "2027-01-01T10:00:00Z", endsAt: null, location: "Zoom" }],
      notifyMembers: true,
    });
  });
});
