import { describe, expect, it, vi } from "vitest";

import {
  getRvAmperageTotals,
  getShelterAssignment,
  getShelterById,
  getShelterByOwnerId,
  getShelterOccupancy,
  getShelterTypeDistribution,
  listShelterAssignments,
  listShelters,
  SHELTER_ASSIGNMENT_FIELDS,
  SHELTER_FIELDS,
} from "./shelters";

function createQuery() {
  const query = {
    select: vi.fn(() => query),
    eq: vi.fn(() => query),
    single: vi.fn(() => query),
  };
  const supabase = {
    from: vi.fn(() => query),
  };
  return { supabase, query };
}

describe("shelter query helpers", () => {
  it("fetches shelters by id and owner", () => {
    const byId = createQuery();
    expect(getShelterById(byId.supabase as never, "shelter-1")).toBe(byId.query);
    expect(byId.supabase.from).toHaveBeenCalledWith("shelters");
    expect(byId.query.select).toHaveBeenCalledWith(SHELTER_FIELDS.withOwner);
    expect(byId.query.eq).toHaveBeenCalledWith("id", "shelter-1");
    expect(byId.query.single).toHaveBeenCalled();

    const byOwner = createQuery();
    getShelterByOwnerId(byOwner.supabase as never, "owner-1", 2026);
    expect(byOwner.query.select).toHaveBeenCalledWith(SHELTER_FIELDS.summary);
    expect(byOwner.query.eq).toHaveBeenCalledWith("owner_user_id", "owner-1");
    expect(byOwner.query.eq).toHaveBeenCalledWith("year", 2026);
    expect(byOwner.query.single).toHaveBeenCalled();
  });

  it("fetches shelter by owner without year filter and with custom fields", () => {
    const byOwner = createQuery();

    getShelterByOwnerId(byOwner.supabase as never, "owner-2", undefined, SHELTER_FIELDS.full);

    expect(byOwner.query.select).toHaveBeenCalledWith(SHELTER_FIELDS.full);
    expect(byOwner.query.eq).toHaveBeenCalledWith("owner_user_id", "owner-2");
    expect(byOwner.query.eq).not.toHaveBeenCalledWith("year", expect.anything());
    expect(byOwner.query.single).toHaveBeenCalled();
  });

  it("lists shelters with owner, type, and year filters", () => {
    const { supabase, query } = createQuery();

    listShelters(supabase as never, { ownerId: "owner-1", shelterType: "rv", year: 2026 });

    expect(query.select).toHaveBeenCalledWith(SHELTER_FIELDS.withOwner);
    expect(query.eq).toHaveBeenCalledWith("owner_user_id", "owner-1");
    expect(query.eq).toHaveBeenCalledWith("shelter_type", "rv");
    expect(query.eq).toHaveBeenCalledWith("year", 2026);
  });

  it("lists shelters with no filters and custom field set", () => {
    const { supabase, query } = createQuery();

    const result = listShelters(supabase as never, {}, SHELTER_FIELDS.summary);

    expect(result).toBe(query);
    expect(query.select).toHaveBeenCalledWith(SHELTER_FIELDS.summary);
    expect(query.eq).not.toHaveBeenCalled();
  });

  it("fetches and lists shelter assignments with filters", () => {
    const assignment = createQuery();
    getShelterAssignment(assignment.supabase as never, "user-1", 2026);
    expect(assignment.supabase.from).toHaveBeenCalledWith("shelter_assignments");
    expect(assignment.query.select).toHaveBeenCalledWith(SHELTER_ASSIGNMENT_FIELDS.withShelter);
    expect(assignment.query.eq).toHaveBeenCalledWith("user_id", "user-1");
    expect(assignment.query.eq).toHaveBeenCalledWith("shelter.year", 2026);
    expect(assignment.query.single).toHaveBeenCalled();

    const list = createQuery();
    listShelterAssignments(list.supabase as never, { shelterId: "shelter-1", userId: "user-1" });
    expect(list.query.select).toHaveBeenCalledWith(SHELTER_ASSIGNMENT_FIELDS.withMember);
    expect(list.query.eq).toHaveBeenCalledWith("shelter_id", "shelter-1");
    expect(list.query.eq).toHaveBeenCalledWith("user_id", "user-1");
  });

  it("fetches/lists shelter assignments without optional filters", () => {
    const assignment = createQuery();
    getShelterAssignment(assignment.supabase as never, "user-2");
    expect(assignment.query.eq).toHaveBeenCalledWith("user_id", "user-2");
    expect(assignment.query.eq).not.toHaveBeenCalledWith("shelter.year", expect.anything());

    const list = createQuery();
    const result = listShelterAssignments(list.supabase as never);
    expect(result).toBe(list.query);
    expect(list.query.select).toHaveBeenCalledWith(SHELTER_ASSIGNMENT_FIELDS.withMember);
    expect(list.query.eq).not.toHaveBeenCalled();
  });

  it("queries shelter occupancy and aggregate views", () => {
    const occupancy = createQuery();
    getShelterOccupancy(occupancy.supabase as never, "shelter-1");
    expect(occupancy.supabase.from).toHaveBeenCalledWith("shelter_occupancy");
    expect(occupancy.query.select).toHaveBeenCalledWith("*");
    expect(occupancy.query.eq).toHaveBeenCalledWith("shelter_id", "shelter-1");

    const rvTotals = createQuery();
    getRvAmperageTotals(rvTotals.supabase as never);
    expect(rvTotals.supabase.from).toHaveBeenCalledWith("rv_amperage_totals");
    expect(rvTotals.query.select).toHaveBeenCalledWith("*");

    const distribution = createQuery();
    getShelterTypeDistribution(distribution.supabase as never);
    expect(distribution.supabase.from).toHaveBeenCalledWith("shelter_type_distribution");
    expect(distribution.query.select).toHaveBeenCalledWith("*");
  });

  it("queries shelter occupancy without shelter filter", () => {
    const occupancy = createQuery();
    const result = getShelterOccupancy(occupancy.supabase as never);

    expect(result).toBe(occupancy.query);
    expect(occupancy.supabase.from).toHaveBeenCalledWith("shelter_occupancy");
    expect(occupancy.query.select).toHaveBeenCalledWith("*");
    expect(occupancy.query.eq).not.toHaveBeenCalled();
  });
});
