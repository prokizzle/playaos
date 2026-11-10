import {
  ApiClientError,
  type Member as ApiMember,
  createClient as createApiClient,
  type PlayaOSClient,
} from "@playaos/api-client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { createClient } from "@/lib/supabase/server";

import { buildMembersDomain } from "./members";

vi.mock("@/lib/supabase/server", () => ({ createClient: vi.fn() }));

const mockedCreateClient = vi.mocked(createClient);

const API_MEMBER: ApiMember = {
  id: "m1",
  firstName: "Ada",
  lastName: "Lovelace",
  name: "Ada Lovelace",
  email: "ada@example.com",
  phone: "+15550001111",
  role: "member",
  status: "active",
  orgId: "org-1",
  createdAt: "2026-01-01T00:00:00Z",
  playaName: "Sparkle",
  profilePhotoPath: "photos/ada.jpg",
  adminRoles: ["membership"],
  isDeveloper: false,
  yearJoined: 2019,
};

const NORMALIZED = {
  id: "m1",
  firstName: "Ada",
  lastName: "Lovelace",
  name: "Ada Lovelace",
  email: "ada@example.com",
  phone: "+15550001111",
  role: "member",
  status: "active",
  playaName: "Sparkle",
  profilePhotoPath: "photos/ada.jpg",
  adminRoles: ["membership"],
  isDeveloper: false,
  yearJoined: 2019,
  burningManBefore: null,
};

function fakeClient(get: (id: string) => Promise<ApiMember>): () => PlayaOSClient {
  return () => ({ members: { get } }) as unknown as PlayaOSClient;
}

function fakeListClient(
  list: (params?: unknown) => Promise<{ data: ApiMember[]; nextCursor: string | null; total?: number }>,
) {
  return () => ({ members: { list } }) as unknown as PlayaOSClient;
}

/** Thenable query chain: every builder method returns itself, and `await` yields `{ data }`. */
function chainable(result: { data: unknown; error?: unknown }) {
  const obj: Record<string, unknown> = {
    // biome-ignore lint/suspicious/noThenProperty: the Supabase query builder is awaited directly (`await query`), so the mock must be thenable
    then: (resolve: (v: unknown) => void) => resolve(result),
  };
  for (const method of ["eq", "neq", "order", "ilike", "in"]) {
    obj[method] = vi.fn(() => obj);
  }
  return obj as Record<string, ReturnType<typeof vi.fn>> & { then: typeof obj.then };
}

function stubDirectory(opts: { campYears: unknown[]; profiles: unknown[] }) {
  const profilesChain = chainable({ data: opts.profiles, error: null });
  mockedCreateClient.mockResolvedValue({
    from: vi.fn((table: string) =>
      table === "member_camp_years"
        ? { select: vi.fn().mockResolvedValue({ data: opts.campYears, error: null }) }
        : { select: vi.fn(() => profilesChain) },
    ),
  } as never);
  return profilesChain;
}

/** Minimal Supabase stub for the legacy read: `from().select().eq().single()` + `auth.getSession()`. */
function stubSupabase(opts: { singleResult: { data: unknown; error: unknown }; sessionUserId?: string | null }) {
  const single = vi.fn().mockResolvedValue(opts.singleResult);
  const eq = vi.fn().mockReturnValue({ single });
  const select = vi.fn().mockReturnValue({ eq });
  mockedCreateClient.mockResolvedValue({
    from: vi.fn().mockReturnValue({ select }),
    auth: {
      getSession: vi
        .fn()
        .mockResolvedValue({ data: { session: opts.sessionUserId ? { user: { id: opts.sessionUserId } } : null } }),
    },
  } as never);
  return { select, eq, single };
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("members domain — playaos backend", () => {
  it("reads GET /members/{id} and normalizes the row", async () => {
    const get = vi.fn().mockResolvedValue(API_MEMBER);
    const domain = buildMembersDomain(fakeClient(get), "playaos");

    await expect(domain.getById("m1")).resolves.toEqual(NORMALIZED);
    expect(get).toHaveBeenCalledWith("m1");
  });

  it("preserves first-timer eligibility from the verified member projection", async () => {
    const domain = buildMembersDomain(
      fakeClient(vi.fn().mockResolvedValue({ ...API_MEMBER, burningManBefore: false })),
      "playaos",
    );
    await expect(domain.getById("me")).resolves.toMatchObject({ burningManBefore: false });
  });

  it('passes the literal "me" through to the API', async () => {
    const get = vi.fn().mockResolvedValue(API_MEMBER);
    const domain = buildMembersDomain(fakeClient(get), "playaos");

    await domain.getById("me");

    expect(get).toHaveBeenCalledWith("me");
  });

  it("defaults optional fields when the API omits them", async () => {
    const get = vi.fn().mockResolvedValue({
      id: "m2",
      firstName: "Grace",
      lastName: "Hopper",
      name: null,
      email: "grace@example.com",
      role: null,
      status: null,
      orgId: "org-1",
      createdAt: null,
    });
    const domain = buildMembersDomain(fakeClient(get), "playaos");

    await expect(domain.getById("m2")).resolves.toEqual({
      id: "m2",
      firstName: "Grace",
      lastName: "Hopper",
      name: null,
      email: "grace@example.com",
      phone: null,
      role: null,
      status: null,
      playaName: null,
      profilePhotoPath: null,
      adminRoles: [],
      isDeveloper: false,
      yearJoined: null,
      burningManBefore: null,
    });
  });

  it("returns null on a 404", async () => {
    const get = vi.fn().mockRejectedValue(new ApiClientError(404, "not_found", "no such member"));
    const domain = buildMembersDomain(fakeClient(get), "playaos");

    await expect(domain.getById("missing")).resolves.toBeNull();
  });

  it("returns null on a 401 (rejected member token)", async () => {
    const get = vi.fn().mockRejectedValue(new ApiClientError(401, "unauthorized", "bad token"));
    const domain = buildMembersDomain(fakeClient(get), "playaos");

    await expect(domain.getById("me")).resolves.toBeNull();
  });

  it("rethrows any other API error", async () => {
    const get = vi.fn().mockRejectedValue(new ApiClientError(500, "internal", "boom"));
    const domain = buildMembersDomain(fakeClient(get), "playaos");

    await expect(domain.getById("m1")).rejects.toBeInstanceOf(ApiClientError);
  });
});

describe("members domain — legacy backend", () => {
  it("reads the Supabase profiles row and maps snake_case → camelCase", async () => {
    const { eq, single } = stubSupabase({
      singleResult: {
        data: {
          id: "m1",
          first_name: "Ada",
          last_name: "Lovelace",
          name: "Ada Lovelace",
          email: "ada@example.com",
          phone: "+15550001111",
          role: "member",
          status: "active",
          playa_name: "Sparkle",
          profile_photo_path: "photos/ada.jpg",
          admin_roles: ["membership"],
          is_developer: false,
          year_joined: 2019,
        },
        error: null,
      },
    });

    const domain = buildMembersDomain(fakeClient(vi.fn()), "legacy");

    await expect(domain.getById("m1")).resolves.toEqual(NORMALIZED);
    expect(eq).toHaveBeenCalledWith("id", "m1");
    expect(single).toHaveBeenCalled();
  });

  it('resolves "me" from the session before querying', async () => {
    const { eq } = stubSupabase({
      sessionUserId: "session-user",
      singleResult: { data: { id: "session-user", first_name: "A", last_name: "B", email: "a@b.c" }, error: null },
    });

    const domain = buildMembersDomain(fakeClient(vi.fn()), "legacy");

    await domain.getById("me");

    expect(eq).toHaveBeenCalledWith("id", "session-user");
  });

  it('returns null for "me" with no session', async () => {
    stubSupabase({ sessionUserId: null, singleResult: { data: null, error: null } });

    const domain = buildMembersDomain(fakeClient(vi.fn()), "legacy");

    await expect(domain.getById("me")).resolves.toBeNull();
  });

  it("returns null when the row is absent", async () => {
    stubSupabase({ singleResult: { data: null, error: { code: "PGRST116" } } });

    const domain = buildMembersDomain(fakeClient(vi.fn()), "legacy");

    await expect(domain.getById("missing")).resolves.toBeNull();
  });
});

describe("members domain — listDirectory (PLA-1189)", () => {
  it("playaos: maps the API rows and passes role/search/attending", async () => {
    const list = vi.fn().mockResolvedValue({
      data: [{ ...API_MEMBER, yearsAttended: [2024, 2025], attendanceResponse: "attending" }],
      nextCursor: null,
    });
    const domain = buildMembersDomain(fakeListClient(list), "playaos");

    const rows = await domain.listDirectory({ search: "ada", attendingOnly: true });

    expect(rows[0]).toMatchObject({
      id: "m1",
      playaName: "Sparkle",
      email: "ada@example.com",
      // API_MEMBER has no is747Alumni → default false
      is747: false,
      yearsAttended: [2024, 2025],
      isAttendingThisYear: true,
    });
    expect(list).toHaveBeenCalledWith({
      role: "member",
      q: "ada",
      attending: "true",
      limit: 100,
      offset: 0,
      sortBy: "name",
      sortOrder: "asc",
    });
  });

  it("reads all directory pages beyond one hundred members", async () => {
    const list = vi
      .fn()
      .mockResolvedValueOnce({
        data: Array.from({ length: 100 }, (_, i) => ({ ...API_MEMBER, id: `m${i}` })),
        total: 101,
      })
      .mockResolvedValueOnce({ data: [{ ...API_MEMBER, id: "last" }], total: 101 });
    const domain = buildMembersDomain(fakeListClient(list), "playaos");
    expect(await domain.listDirectory()).toHaveLength(101);
    expect(list).toHaveBeenLastCalledWith(expect.objectContaining({ offset: 100, limit: 100 }));
  });

  it("playaos: requests the admin role for the council block", async () => {
    const list = vi.fn().mockResolvedValue({ data: [], nextCursor: null });
    const domain = buildMembersDomain(fakeListClient(list), "playaos");

    await domain.listDirectory({ role: "admin" });

    expect(list).toHaveBeenCalledWith({
      role: "admin",
      q: undefined,
      attending: undefined,
      limit: 100,
      offset: 0,
      sortBy: "name",
      sortOrder: "asc",
    });
  });

  it("published SDK 0.56 serializes the additive safe-mode query unchanged", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ data: [], total: 0, nextCursor: null }));
    try {
      const client = createApiClient({ baseUrl: "https://canonical.test", apiKey: "pk" }).withMember("member-jwt");
      const domain = buildMembersDomain(() => client, "playaos");
      await domain.listDirectoryPage({ directoryMode: true, search: "Sparkle", homeCity: "Oak", limit: 50, offset: 0 });
      const [url, init] = fetchMock.mock.calls[0];
      const params = new URL(String(url)).searchParams;
      expect(params.get("directory")).toBe("true");
      expect(params.get("q")).toBe("Sparkle");
      expect(params.get("homeCity")).toBe("Oak");
      expect(params.has("eventId")).toBe(false);
      expect(new Headers(init?.headers).get("X-PlayaOS-Member-Token")).toBe("member-jwt");
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("directory mode sends the mobile app's eventId on the URL (playa-0i3qp.11.83)", async () => {
    const fetchMock = vi
      .spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(Response.json({ data: [], total: 0, nextCursor: null }));
    try {
      const client = createApiClient({ baseUrl: "https://canonical.test", apiKey: "pk" }).withMember("member-jwt");
      const domain = buildMembersDomain(() => client, "playaos");
      await domain.listDirectoryPage({ directoryMode: true, eventId: "event-2041", limit: 50, offset: 0 });
      const params = new URL(String(fetchMock.mock.calls[0][0])).searchParams;
      expect(params.get("directory")).toBe("true");
      expect(params.get("eventId")).toBe("event-2041");
    } finally {
      fetchMock.mockRestore();
    }
  });

  it("explicit directory mode forwards safe filters in one request without enumerating private profiles", async () => {
    const list = vi
      .fn()
      .mockResolvedValue({ data: [{ ...API_MEMBER, homeCity: "Oakland", email: undefined }], total: 3 });
    const domain = buildMembersDomain(fakeListClient(list), "playaos");
    const response = await domain.listDirectoryPage({
      directoryMode: true,
      search: "Sparkle",
      id: "m1",
      homeCity: "Oak",
      shelterId: "s1",
      shiftTypeId: "t1",
      attending: false,
      limit: 1,
      offset: 2,
    });
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({
      directory: "true",
      q: "Sparkle",
      id: "m1",
      homeCity: "Oak",
      shelterId: "s1",
      shiftTypeId: "t1",
      attending: "false",
      limit: 1,
      offset: 2,
    });
    expect(response).toMatchObject({ total: 3, items: [{ id: "m1", homeCity: "Oakland", email: null }] });
  });

  it("playaos listDirectoryPage: one request for one page, with the API total", async () => {
    const list = vi.fn().mockResolvedValue({ data: [{ ...API_MEMBER, attendanceResponse: "attending" }], total: 240 });
    const domain = buildMembersDomain(fakeListClient(list), "playaos");

    const page = await domain.listDirectoryPage({ attendingOnly: true, limit: 20, offset: 40 });

    expect(page.total).toBe(240);
    expect(page.items).toHaveLength(1);
    expect(page.items[0]).toMatchObject({ id: "m1", isAttendingThisYear: true });
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith({
      roles: "admin,member",
      attending: "true",
      sortBy: "name",
      sortOrder: "asc",
      limit: 20,
      offset: 40,
    });
  });

  it("playaos listDirectoryPage: search narrows server-side, matches names only, and pages the matches", async () => {
    const list = vi.fn().mockResolvedValue({
      data: [
        { ...API_MEMBER, id: "a", name: "Ada Lovelace" },
        // matched the API's `q` by email only — not a directory name match
        { ...API_MEMBER, id: "b", name: "Bob Smith", email: "ada.fan@example.com" },
        { ...API_MEMBER, id: "c", name: "Grace Adams" },
        { ...API_MEMBER, id: "d", name: "Nadia Ada" },
      ],
      total: 4,
    });
    const domain = buildMembersDomain(fakeListClient(list), "playaos");

    const page = await domain.listDirectoryPage({ search: "Ada", limit: 1, offset: 1 });

    expect(page.total).toBe(3);
    expect(page.items.map((row) => row.id)).toEqual(["c"]);
    expect(list).toHaveBeenCalledTimes(1);
    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ roles: "admin,member", q: "Ada", attending: undefined, limit: 100, offset: 0 }),
    );
  });

  it("legacy listDirectoryPage: the route's query — admin+member, name search, attending join, range, count", async () => {
    const year = new Date().getFullYear();
    const profiles: Record<string, ReturnType<typeof vi.fn>> = {};
    for (const method of ["select", "in", "order", "eq", "ilike"]) profiles[method] = vi.fn(() => profiles);
    profiles.range = vi.fn().mockResolvedValue({
      data: [
        {
          id: "m1",
          name: "Ada Lovelace",
          profile_photo_path: "p.jpg",
          year_joined: 2019,
          role: "member",
          bio: "hi",
          is_747_alumni: true,
          member_camp_years: [{ user_id: "m1", year, attendance_response: "attending" }],
        },
      ],
      error: null,
      count: 12,
    });
    const history = {
      select: vi.fn(() => history),
      in: vi.fn().mockResolvedValue({
        data: [
          { user_id: "m1", year: year - 2, attendance_response: "attending" },
          { user_id: "m1", year: year - 1, attendance_response: "not_attending" },
          { user_id: "m1", year, attendance_response: "attending" },
        ],
        error: null,
      }),
    };
    mockedCreateClient.mockResolvedValue({
      from: vi.fn((table: string) => (table === "profiles" ? profiles : history)),
    } as never);
    const domain = buildMembersDomain(fakeClient(vi.fn()), "legacy");

    const page = await domain.listDirectoryPage({ search: "ada", attendingOnly: true, limit: 10, offset: 20 });

    expect(page.total).toBe(12);
    expect(page.items[0]).toMatchObject({
      id: "m1",
      name: "Ada Lovelace",
      profilePhotoPath: "p.jpg",
      yearJoined: 2019,
      bio: "hi",
      is747: true,
      yearsAttended: [year - 2, year],
      isAttendingThisYear: true,
    });
    expect(profiles.select).toHaveBeenCalledWith(expect.stringContaining("member_camp_years!inner("), {
      count: "exact",
    });
    expect(profiles.in).toHaveBeenCalledWith("role", ["member", "admin"]);
    expect(profiles.order).toHaveBeenCalledWith("name", { ascending: true });
    expect(profiles.eq).toHaveBeenCalledWith("member_camp_years.year", year);
    expect(profiles.eq).toHaveBeenCalledWith("member_camp_years.attendance_response", "attending");
    expect(profiles.ilike).toHaveBeenCalledWith("name", "%ada%");
    expect(profiles.range).toHaveBeenCalledWith(20, 29);
    expect(history.in).toHaveBeenCalledWith("user_id", ["m1"]);
  });

  it('playaos listAdmin: maps the page, sends the "all" multi-value defaults, returns total', async () => {
    const list = vi.fn().mockResolvedValue({
      data: [
        {
          ...API_MEMBER,
          attendanceResponse: "attending",
          shelterWizardDone: true,
          shelterAssignmentStatus: "confirmed",
          invitedAt: "2026-02-01T00:00:00.000Z",
        },
      ],
      nextCursor: null,
      total: 137,
    });
    const domain = buildMembersDomain(fakeListClient(list), "playaos");

    const result = await domain.listAdmin({ sortBy: "created_at", sortOrder: "asc", limit: 20, offset: 40 });

    expect(result.total).toBe(137);
    expect(result.limit).toBe(20);
    expect(result.offset).toBe(40);
    expect(result.members[0]).toMatchObject({
      isAttendingThisYear: true,
      shelterWizardDone: true,
      shelterAssignmentStatus: "confirmed",
      invitedAt: "2026-02-01T00:00:00.000Z",
    });
    expect(list).toHaveBeenCalledWith({
      roles: "admin,member",
      statuses: "active,inactive",
      q: undefined,
      sortBy: "createdAt",
      sortOrder: "asc",
      attending: undefined,
      limit: 20,
      offset: 40,
    });
  });

  it("playaos listAdmin: forwards an explicit role/status and attending=true", async () => {
    const list = vi.fn().mockResolvedValue({ data: [], nextCursor: null, total: 0 });
    const domain = buildMembersDomain(fakeListClient(list), "playaos");

    await domain.listAdmin({ role: "admin", status: "inactive", attending: "true" });

    expect(list).toHaveBeenCalledWith(
      expect.objectContaining({ roles: "admin", statuses: "inactive", attending: "true" }),
    );
  });

  it("legacy: attaches camp-year history, attendance, and gates socials", async () => {
    stubDirectory({
      campYears: [
        { user_id: "m1", year: 2024, attendance_response: "attending" },
        { user_id: "m1", year: 2026, attendance_response: "attending" },
      ],
      profiles: [
        {
          id: "m1",
          name: "Ada Lovelace",
          playa_name: "Sparkle",
          directory_name_display: "both",
          profile_photo_path: "p.jpg",
          email: "ada@example.com",
          home_city: "Reno",
          role: "member",
          is_747_alumni: true,
          social_media: { instagram: "ada" },
          show_socials_in_directory: false,
        },
      ],
    });

    const domain = buildMembersDomain(fakeClient(vi.fn()), "legacy");
    const rows = await domain.listDirectory();

    expect(rows[0]).toMatchObject({
      id: "m1",
      playaName: "Sparkle",
      email: "ada@example.com",
      is747: true,
      yearsAttended: [2024, 2026],
      isAttendingThisYear: true,
      showSocialsInDirectory: false,
      // socials hidden by the member's preference
      socialMedia: null,
    });
  });
});
