import type { SupabaseClient } from "@supabase/supabase-js";
import { describe, expect, it, vi } from "vitest";

import type { Database } from "@/types/database";

import { getProfileByEmail, getProfileById, listProfiles, PROFILE_FIELDS } from "./profiles";

type Client = SupabaseClient<Database>;

// Mock Supabase client
function createMockClient() {
  const mockSingle = vi.fn().mockResolvedValue({ data: { id: "123" }, error: null });
  const mockEq = vi.fn().mockReturnValue({ single: mockSingle, eq: vi.fn() });
  const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
  const mockFrom = vi.fn().mockReturnValue({ select: mockSelect });

  return {
    from: mockFrom,
    _mocks: { mockFrom, mockSelect, mockEq, mockSingle },
  } as unknown as Client & {
    _mocks: {
      mockFrom: typeof mockFrom;
      mockSelect: typeof mockSelect;
      mockEq: typeof mockEq;
      mockSingle: typeof mockSingle;
    };
  };
}

describe("PROFILE_FIELDS", () => {
  it("exports expected field constants", () => {
    expect(PROFILE_FIELDS.summary).toBe("id, name, first_name, last_name, email, role, status");
    expect(PROFILE_FIELDS.forEmail).toBe("id, name, first_name, last_name, email");
    expect(PROFILE_FIELDS.forAuth).toBe("id, role, status");
    expect(PROFILE_FIELDS.full).toBe("*");
  });
});

describe("getProfileById", () => {
  it("queries profiles table with id and default fields", async () => {
    const client = createMockClient();

    await getProfileById(client, "user-123");

    expect(client._mocks.mockFrom).toHaveBeenCalledWith("profiles");
    expect(client._mocks.mockSelect).toHaveBeenCalledWith(PROFILE_FIELDS.summary);
    expect(client._mocks.mockEq).toHaveBeenCalledWith("id", "user-123");
    expect(client._mocks.mockSingle).toHaveBeenCalled();
  });

  it("uses custom fields when provided", async () => {
    const client = createMockClient();

    await getProfileById(client, "user-123", PROFILE_FIELDS.forAuth);

    expect(client._mocks.mockSelect).toHaveBeenCalledWith(PROFILE_FIELDS.forAuth);
  });
});

describe("getProfileByEmail", () => {
  it("queries profiles table with email and default fields", async () => {
    const client = createMockClient();

    await getProfileByEmail(client, "test@example.com");

    expect(client._mocks.mockFrom).toHaveBeenCalledWith("profiles");
    expect(client._mocks.mockSelect).toHaveBeenCalledWith(PROFILE_FIELDS.summary);
    expect(client._mocks.mockEq).toHaveBeenCalledWith("email", "test@example.com");
    expect(client._mocks.mockSingle).toHaveBeenCalled();
  });

  it("uses custom fields when provided", async () => {
    const client = createMockClient();

    await getProfileByEmail(client, "test@example.com", "id, email");

    expect(client._mocks.mockSelect).toHaveBeenCalledWith("id, email");
  });
});

describe("listProfiles", () => {
  function createSimpleMockClient() {
    const mockEq = vi.fn().mockReturnThis();
    const mockSelect = vi.fn().mockReturnValue({ eq: mockEq });
    const mockFrom = vi.fn().mockReturnValue({ select: mockSelect });
    return { client: { from: mockFrom } as unknown as Client, mockFrom, mockSelect, mockEq };
  }

  it("queries profiles table with default fields and no filters", () => {
    const { client, mockFrom, mockSelect, mockEq } = createSimpleMockClient();

    listProfiles(client);

    expect(mockFrom).toHaveBeenCalledWith("profiles");
    expect(mockSelect).toHaveBeenCalledWith(PROFILE_FIELDS.summary);
    expect(mockEq).not.toHaveBeenCalled();
  });

  it("applies role filter", () => {
    const { client, mockEq } = createSimpleMockClient();

    listProfiles(client, { role: "admin" });

    expect(mockEq).toHaveBeenCalledWith("role", "admin");
  });

  it("applies status filter", () => {
    const { client, mockEq } = createSimpleMockClient();

    listProfiles(client, { status: "active" });

    expect(mockEq).toHaveBeenCalledWith("status", "active");
  });

  it("applies multiple filters", () => {
    const { client, mockEq } = createSimpleMockClient();

    listProfiles(client, { role: "member", status: "active" });

    expect(mockEq).toHaveBeenCalledWith("role", "member");
    expect(mockEq).toHaveBeenCalledWith("status", "active");
  });

  it("uses custom fields when provided", () => {
    const { client, mockSelect } = createSimpleMockClient();

    listProfiles(client, {}, PROFILE_FIELDS.forEmail);

    expect(mockSelect).toHaveBeenCalledWith(PROFILE_FIELDS.forEmail);
  });
});
