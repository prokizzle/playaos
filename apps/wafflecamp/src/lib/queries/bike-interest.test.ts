import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/errors/logger", () => ({
  logError: vi.fn(),
}));

import {
  getCurrentYearBikeInterest,
  listBikeInterestForYear,
  loadConfirmedShelterUserIds,
  loadFullySignedUserIds,
} from "./bike-interest";

const mockMaybeSingle = vi.fn();
const mockSelect = vi.fn();

const supabaseStub: { from: ReturnType<typeof vi.fn> } = {
  from: vi.fn(() => ({
    select: mockSelect,
  })),
};

beforeEach(() => {
  vi.clearAllMocks();
  supabaseStub.from = vi.fn(() => ({ select: mockSelect }));
});

describe("getCurrentYearBikeInterest", () => {
  it("returns row when present", async () => {
    mockSelect.mockReturnValue({
      eq: () => ({
        eq: () => ({ maybeSingle: mockMaybeSingle }),
      }),
    });
    mockMaybeSingle.mockResolvedValue({
      data: { wants_bike_rental: true, bike_type_preference: "ebike" },
      error: null,
    });

    const result = await getCurrentYearBikeInterest(supabaseStub as never, "user-1", 2026);
    expect(result).toEqual({ wants_bike_rental: true, bike_type_preference: "ebike" });
  });

  it("returns null when row missing", async () => {
    mockSelect.mockReturnValue({
      eq: () => ({
        eq: () => ({ maybeSingle: mockMaybeSingle }),
      }),
    });
    mockMaybeSingle.mockResolvedValue({ data: null, error: null });

    const result = await getCurrentYearBikeInterest(supabaseStub as never, "user-1", 2026);
    expect(result).toBeNull();
  });

  it("throws on db error", async () => {
    mockSelect.mockReturnValue({
      eq: () => ({
        eq: () => ({ maybeSingle: mockMaybeSingle }),
      }),
    });
    mockMaybeSingle.mockResolvedValue({ data: null, error: { message: "boom" } });

    await expect(getCurrentYearBikeInterest(supabaseStub as never, "user-1", 2026)).rejects.toThrow(
      "Failed to load bike interest",
    );
  });
});

describe("listBikeInterestForYear", () => {
  it("returns joined rows with shelter-assignment flag and filters out attendance_response='not_attending'", async () => {
    const rawRows = [
      {
        user_id: "a",
        wants_bike_rental: true,
        bike_type_preference: "ebike",
        arrival_date: "2026-08-24",
        attendance_response: "attending",
        transport_mode: "personal_vehicle",
        shelter_wizard_done: true,
        profiles: {
          name: "Alex",
          email: "a@x",
          first_name: "Alex",
          last_name: "Member",
          phone: "555-555-0000",
          emergency_contact_name: "Emergency Contact",
          emergency_contact_phone: "555-555-9999",
          dietary_restrictions: ["none"],
          tshirt_size: "M",
          onboarding_password_done: true,
        },
      },
      {
        user_id: "b",
        wants_bike_rental: null,
        bike_type_preference: null,
        arrival_date: null,
        attendance_response: null,
        transport_mode: null,
        shelter_wizard_done: null,
        profiles: {
          name: "Bea",
          email: "b@x",
          first_name: "Bea",
          last_name: "Member",
          phone: "555-555-0000",
          emergency_contact_name: "Emergency Contact",
          emergency_contact_phone: "555-555-9999",
          dietary_restrictions: ["none"],
          tshirt_size: "M",
          onboarding_password_done: true,
        },
      },
    ];
    const returns = vi.fn().mockResolvedValue({ data: rawRows, error: null });
    const or = vi.fn(() => ({ returns }));
    const memberCampYearsEq = vi.fn(() => ({ or }));
    // shelter_assignments chain: select → eq(status) → eq(year) returns confirmed list
    const shelterReturns = vi.fn().mockResolvedValue({ data: [{ user_id: "b" }], error: null });
    const shelterEqYear = vi.fn(() => ({ returns: shelterReturns }));
    const shelterEqStatus = vi.fn(() => ({ eq: shelterEqYear }));
    const shelterSelect = vi.fn(() => ({ eq: shelterEqStatus }));
    // documents chain: select → eq(year) → eq(is_active) → eq(document_type) → returns
    // doc-1 has html_content so it isn't section-dependent and skips the broken filter.
    const docsReturns = vi.fn().mockResolvedValue({
      data: [{ id: "doc-1", html_content: "<p>x</p>", file_path: null, external_url: null }],
      error: null,
    });
    const docsEqType = vi.fn(() => ({ returns: docsReturns }));
    const docsEqActive = vi.fn(() => ({ eq: docsEqType }));
    const docsEqYear = vi.fn(() => ({ eq: docsEqActive }));
    const docsSelect = vi.fn(() => ({ eq: docsEqYear }));
    // document_signatures chain: select → in(document_id) → returns
    // User "a" signed doc-1 (fully signed); user "b" never signed (has unsigned).
    const sigReturns = vi.fn().mockResolvedValue({ data: [{ user_id: "a", document_id: "doc-1" }], error: null });
    const sigIn = vi.fn(() => ({ returns: sigReturns }));
    const sigSelect = vi.fn(() => ({ in: sigIn }));
    supabaseStub.from = vi.fn((table: string) => {
      if (table === "member_camp_years") return { select: () => ({ eq: memberCampYearsEq }) };
      if (table === "shelter_assignments") return { select: shelterSelect };
      if (table === "documents") return { select: docsSelect };
      if (table === "document_signatures") return { select: sigSelect };
      throw new Error(`Unexpected table: ${table}`);
    }) as never;

    const result = await listBikeInterestForYear(supabaseStub as never, 2026);
    expect(result).toEqual([
      { ...rawRows[0], has_confirmed_shelter: false, has_unsigned_documents: false },
      { ...rawRows[1], has_confirmed_shelter: true, has_unsigned_documents: true },
    ]);
    expect(memberCampYearsEq).toHaveBeenCalledWith("year", 2026);
    expect(or).toHaveBeenCalledWith("attendance_response.is.null,attendance_response.neq.not_attending");
    expect(shelterEqStatus).toHaveBeenCalledWith("status", "confirmed");
    expect(shelterEqYear).toHaveBeenCalledWith("shelter.year", 2026);
  });
});

describe("loadConfirmedShelterUserIds", () => {
  it("throws on db error so callers don't silently undercount", async () => {
    const shelterReturns = vi.fn().mockResolvedValue({ data: null, error: { message: "boom" } });
    const shelterEqYear = vi.fn(() => ({ returns: shelterReturns }));
    const shelterEqStatus = vi.fn(() => ({ eq: shelterEqYear }));
    const shelterSelect = vi.fn(() => ({ eq: shelterEqStatus }));
    supabaseStub.from = vi.fn(() => ({ select: shelterSelect })) as never;

    await expect(loadConfirmedShelterUserIds(supabaseStub as never, 2026)).rejects.toThrow(
      "Failed to load confirmed shelter assignments",
    );
  });

  it("returns user_id set on success", async () => {
    const shelterReturns = vi.fn().mockResolvedValue({ data: [{ user_id: "u1" }, { user_id: "u2" }], error: null });
    const shelterEqYear = vi.fn(() => ({ returns: shelterReturns }));
    const shelterEqStatus = vi.fn(() => ({ eq: shelterEqYear }));
    const shelterSelect = vi.fn(() => ({ eq: shelterEqStatus }));
    supabaseStub.from = vi.fn(() => ({ select: shelterSelect })) as never;

    const result = await loadConfirmedShelterUserIds(supabaseStub as never, 2026);
    expect(result).toEqual(new Set(["u1", "u2"]));
  });
});

describe("loadFullySignedUserIds", () => {
  interface DocRow {
    id: string;
    html_content: string | null;
    file_path: string | null;
    external_url: string | null;
  }
  const htmlDoc = (id: string): DocRow => ({ id, html_content: "<p>x</p>", file_path: null, external_url: null });
  const sectionDoc = (id: string): DocRow => ({ id, html_content: null, file_path: null, external_url: null });

  const mockDocsChain = (docsResult: { data: DocRow[] | null; error: { message: string } | null }) => {
    const docsReturns = vi.fn().mockResolvedValue(docsResult);
    const docsEqType = vi.fn(() => ({ returns: docsReturns }));
    const docsEqActive = vi.fn(() => ({ eq: docsEqType }));
    const docsEqYear = vi.fn(() => ({ eq: docsEqActive }));
    return vi.fn(() => ({ eq: docsEqYear }));
  };

  const mockSectionsChain = (sectionsResult: {
    data: { document_id: string }[] | null;
    error: { message: string } | null;
  }) => {
    const sectionsReturns = vi.fn().mockResolvedValue(sectionsResult);
    const sectionsIn = vi.fn(() => ({ returns: sectionsReturns }));
    return vi.fn(() => ({ in: sectionsIn }));
  };

  const mockSigChain = (sigResult: {
    data: { user_id: string; document_id: string }[] | null;
    error: { message: string } | null;
  }) => {
    const sigReturns = vi.fn().mockResolvedValue(sigResult);
    const sigIn = vi.fn(() => ({ returns: sigReturns }));
    return vi.fn(() => ({ in: sigIn }));
  };

  it("returns hasRequiredDocs=false when no active required docs exist", async () => {
    const docsSelect = mockDocsChain({ data: [], error: null });
    supabaseStub.from = vi.fn((table: string) => {
      if (table === "documents") return { select: docsSelect };
      throw new Error(`Unexpected table: ${table}`);
    }) as never;

    const result = await loadFullySignedUserIds(supabaseStub as never, 2026);
    expect(result).toEqual({ fullySigned: new Set(), hasRequiredDocs: false });
  });

  it("returns users who have signed every required doc", async () => {
    const docsSelect = mockDocsChain({ data: [htmlDoc("d1"), htmlDoc("d2")], error: null });
    const sigSelect = mockSigChain({
      data: [
        { user_id: "u1", document_id: "d1" },
        { user_id: "u1", document_id: "d2" },
        { user_id: "u2", document_id: "d1" }, // missing d2 — not fully signed
      ],
      error: null,
    });
    supabaseStub.from = vi.fn((table: string) => {
      if (table === "documents") return { select: docsSelect };
      if (table === "document_signatures") return { select: sigSelect };
      throw new Error(`Unexpected table: ${table}`);
    }) as never;

    const result = await loadFullySignedUserIds(supabaseStub as never, 2026);
    expect(result).toEqual({ fullySigned: new Set(["u1"]), hasRequiredDocs: true });
  });

  it("excludes broken section-dependent docs so a single broken doc does not bar users from fullySigned", async () => {
    // d1 has html_content (rendered fine, blocking). d2 needs sections but has none (broken — gate filters it).
    // The member layout drops d2 from `unsignedDocs`, so a user who signed d1 passes the gate. The fully-signed
    // set must agree: the broken doc must NOT be counted against the user.
    const docsSelect = mockDocsChain({ data: [htmlDoc("d1"), sectionDoc("d2")], error: null });
    // contract_sections query only includes section-dependent docs (just d2). It returns zero rows → d2 is broken.
    const sectionsSelect = mockSectionsChain({ data: [], error: null });
    const sigSelect = mockSigChain({
      data: [{ user_id: "u1", document_id: "d1" }],
      error: null,
    });
    supabaseStub.from = vi.fn((table: string) => {
      if (table === "documents") return { select: docsSelect };
      if (table === "contract_sections") return { select: sectionsSelect };
      if (table === "document_signatures") return { select: sigSelect };
      throw new Error(`Unexpected table: ${table}`);
    }) as never;

    const result = await loadFullySignedUserIds(supabaseStub as never, 2026);
    // u1 signed d1; d2 is broken and excluded. u1 must be in fullySigned.
    expect(result).toEqual({ fullySigned: new Set(["u1"]), hasRequiredDocs: true });
  });

  it("still excludes users from fullySigned when an unsigned non-broken required doc exists", async () => {
    // d1 needs sections AND has sections (non-broken). d2 has html_content (non-broken).
    const docsSelect = mockDocsChain({ data: [sectionDoc("d1"), htmlDoc("d2")], error: null });
    // d1 has at least one section → not broken.
    const sectionsSelect = mockSectionsChain({ data: [{ document_id: "d1" }], error: null });
    const sigSelect = mockSigChain({
      data: [
        { user_id: "u1", document_id: "d1" },
        { user_id: "u1", document_id: "d2" },
        { user_id: "u2", document_id: "d1" }, // missing d2 — not fully signed
      ],
      error: null,
    });
    supabaseStub.from = vi.fn((table: string) => {
      if (table === "documents") return { select: docsSelect };
      if (table === "contract_sections") return { select: sectionsSelect };
      if (table === "document_signatures") return { select: sigSelect };
      throw new Error(`Unexpected table: ${table}`);
    }) as never;

    const result = await loadFullySignedUserIds(supabaseStub as never, 2026);
    expect(result).toEqual({ fullySigned: new Set(["u1"]), hasRequiredDocs: true });
  });

  it("returns hasRequiredDocs=false when every required doc is broken", async () => {
    const docsSelect = mockDocsChain({ data: [sectionDoc("d1")], error: null });
    const sectionsSelect = mockSectionsChain({ data: [], error: null });
    supabaseStub.from = vi.fn((table: string) => {
      if (table === "documents") return { select: docsSelect };
      if (table === "contract_sections") return { select: sectionsSelect };
      throw new Error(`Unexpected table: ${table}`);
    }) as never;

    const result = await loadFullySignedUserIds(supabaseStub as never, 2026);
    expect(result).toEqual({ fullySigned: new Set(), hasRequiredDocs: false });
  });

  it("throws on documents fetch error", async () => {
    const docsSelect = mockDocsChain({ data: null, error: { message: "doc-boom" } });
    supabaseStub.from = vi.fn(() => ({ select: docsSelect })) as never;

    await expect(loadFullySignedUserIds(supabaseStub as never, 2026)).rejects.toThrow(
      "Failed to load required documents",
    );
  });

  it("throws on contract_sections fetch error", async () => {
    const docsSelect = mockDocsChain({ data: [sectionDoc("d1")], error: null });
    const sectionsSelect = mockSectionsChain({ data: null, error: { message: "sec-boom" } });
    supabaseStub.from = vi.fn((table: string) => {
      if (table === "documents") return { select: docsSelect };
      if (table === "contract_sections") return { select: sectionsSelect };
      throw new Error(`Unexpected table: ${table}`);
    }) as never;

    await expect(loadFullySignedUserIds(supabaseStub as never, 2026)).rejects.toThrow(
      "Failed to load contract sections",
    );
  });

  it("throws on signatures fetch error", async () => {
    const docsSelect = mockDocsChain({ data: [htmlDoc("d1")], error: null });
    const sigSelect = mockSigChain({ data: null, error: { message: "sig-boom" } });
    supabaseStub.from = vi.fn((table: string) => {
      if (table === "documents") return { select: docsSelect };
      if (table === "document_signatures") return { select: sigSelect };
      throw new Error(`Unexpected table: ${table}`);
    }) as never;

    await expect(loadFullySignedUserIds(supabaseStub as never, 2026)).rejects.toThrow(
      "Failed to load document signatures",
    );
  });
});
