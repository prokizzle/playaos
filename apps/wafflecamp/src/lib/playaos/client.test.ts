// @vitest-environment node
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@playaos/api-client", async (importOriginal) => {
  const actual = await importOriginal<typeof import("@playaos/api-client")>();
  return { ...actual, createClient: vi.fn() };
});

import { createClient } from "@playaos/api-client";

import { getPlayaos } from "./client";

const getMember = vi.fn().mockResolvedValue({ id: "m1", email: "a@b.c", name: "A", role: "member" });
const withMember = vi.fn(() => ({ members: { get: getMember } }));

const ORIGINAL_KEY = process.env.PLAYAOS_API_KEY;
const ORIGINAL_OVERRIDE = process.env.PLAYAOS_BACKEND__SESSION;

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(createClient).mockReturnValue({ withMember } as never);
  process.env.PLAYAOS_API_KEY = "pk_live_test";
  process.env.PLAYAOS_BACKEND__SESSION = "playaos";
});

afterEach(() => {
  if (ORIGINAL_KEY === undefined) {
    delete process.env.PLAYAOS_API_KEY;
  } else {
    process.env.PLAYAOS_API_KEY = ORIGINAL_KEY;
  }
  if (ORIGINAL_OVERRIDE === undefined) {
    delete process.env.PLAYAOS_BACKEND__SESSION;
  } else {
    process.env.PLAYAOS_BACKEND__SESSION = ORIGINAL_OVERRIDE;
  }
});

describe("getPlayaos", () => {
  it("binds the supplied member token via withMember", async () => {
    const domains = getPlayaos("member-jwt");
    await domains.session.getCurrentMember();

    expect(createClient).toHaveBeenCalledWith(expect.objectContaining({ apiKey: "pk_live_test" }));
    expect(withMember).toHaveBeenCalledWith("member-jwt");
  });

  it("rejects an empty member token", () => {
    expect(() => getPlayaos("")).toThrow(/requires the member/);
  });
});

it("pins mobile camp dates to canonical reads despite a legacy domain override", async () => {
  const original = process.env.PLAYAOS_BACKEND__IMPORTANT_DATES;
  process.env.PLAYAOS_BACKEND__IMPORTANT_DATES = "legacy";
  const org = vi.fn().mockResolvedValue({ activeCampYear: 2027 });
  const list = vi.fn().mockResolvedValue([]);
  const client = { org: { get: org }, importantDates: { list } } as never;
  withMember.mockReturnValueOnce(client).mockReturnValueOnce(client);
  try {
    const dates = getPlayaos("member-jwt").mobileImportantDates;
    const year = await dates.getActiveYear();
    await dates.list({ year });
    expect(year).toBe(2027);
    expect(list).toHaveBeenCalledWith({ year: 2027 });
    expect(withMember).toHaveBeenCalledWith("member-jwt");
  } finally {
    if (original === undefined) delete process.env.PLAYAOS_BACKEND__IMPORTANT_DATES;
    else process.env.PLAYAOS_BACKEND__IMPORTANT_DATES = original;
  }
});
