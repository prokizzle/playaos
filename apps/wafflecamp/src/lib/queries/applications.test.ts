import { describe, expect, it, vi } from "vitest";

import {
  APPLICATION_FIELDS,
  countApplicationsByStatus,
  getApplicationById,
  getApplicationByUserId,
  listApplications,
} from "./applications";

function createQuery() {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    in: vi.fn(() => query),
    is: vi.fn(() => query),
    not: vi.fn(() => query),
    single: vi.fn(() => query),
  };
  const supabase = {
    from: vi.fn(() => query),
  };
  return { supabase, query };
}

describe("application query helpers", () => {
  it("fetches an application by id with profile fields", () => {
    const { supabase, query } = createQuery();

    expect(getApplicationById(supabase as never, "app-1")).toBe(query);

    expect(supabase.from).toHaveBeenCalledWith("applications");
    expect(query.select).toHaveBeenCalledWith(APPLICATION_FIELDS.withProfile);
    expect(query.eq).toHaveBeenCalledWith("id", "app-1");
    expect(query.single).toHaveBeenCalled();
  });

  it("fetches an application by user id and optional year", () => {
    const { supabase, query } = createQuery();

    getApplicationByUserId(supabase as never, "user-1", 2026);

    expect(query.select).toHaveBeenCalledWith(APPLICATION_FIELDS.summary);
    expect(query.eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(query.eq).toHaveBeenCalledWith("year", 2026);
    expect(query.single).toHaveBeenCalled();
  });

  it("lists applications with scalar and array status filters", () => {
    const scalar = createQuery();
    listApplications(scalar.supabase as never, { status: "pending" });
    expect(scalar.query.eq).toHaveBeenCalledWith("status", "pending");

    const array = createQuery();
    listApplications(array.supabase as never, { status: ["pending", "interview_scheduled"] });
    expect(array.query.in).toHaveBeenCalledWith("status", ["pending", "interview_scheduled"]);
  });

  it("lists applications with year, burner, and referral filters", () => {
    const withReferral = createQuery();
    listApplications(withReferral.supabase as never, {
      year: 2026,
      virginBurner: true,
      hasReferral: true,
    });

    expect(withReferral.query.eq).toHaveBeenCalledWith("year", 2026);
    expect(withReferral.query.eq).toHaveBeenCalledWith("burning_man_before", false);
    expect(withReferral.query.not).toHaveBeenCalledWith("referral_source", "is", null);

    const withoutReferral = createQuery();
    listApplications(withoutReferral.supabase as never, {
      virginBurner: false,
      hasReferral: false,
    });

    expect(withoutReferral.query.eq).toHaveBeenCalledWith("burning_man_before", true);
    expect(withoutReferral.query.is).toHaveBeenCalledWith("referral_source", null);
  });

  it("counts applications by status with optional year", () => {
    const { supabase, query } = createQuery();

    countApplicationsByStatus(supabase as never, 2026);

    expect(supabase.from).toHaveBeenCalledWith("applications");
    expect(query.select).toHaveBeenCalledWith("status", { count: "exact", head: false });
    expect(query.eq).toHaveBeenCalledWith("year", 2026);
  });
});
