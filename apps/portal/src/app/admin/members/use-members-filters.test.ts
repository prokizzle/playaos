import { renderHook } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { useHasActiveFilters, useMembersFilters } from "./use-members-filters";

describe("useMembersFilters", () => {
  afterEach(() => {
    useMembersFilters.getState().resetFilters();
  });

  it("has correct defaults", () => {
    const state = useMembersFilters.getState();
    expect(state.role).toBe("all");
    expect(state.status).toBe("all");
    expect(state.attending).toBe("true");
    expect(state.search).toBe("");
    expect(state.debouncedSearch).toBe("");
  });

  it("updates individual filters", () => {
    useMembersFilters.getState().setRole("admin");
    expect(useMembersFilters.getState().role).toBe("admin");

    useMembersFilters.getState().setStatus("active");
    expect(useMembersFilters.getState().status).toBe("active");

    useMembersFilters.getState().setAttending("all");
    expect(useMembersFilters.getState().attending).toBe("all");

    useMembersFilters.getState().setSearch("test");
    expect(useMembersFilters.getState().search).toBe("test");
  });

  it("resetFilters restores all defaults", () => {
    useMembersFilters.getState().setRole("admin");
    useMembersFilters.getState().setStatus("active");
    useMembersFilters.getState().setAttending("all");
    useMembersFilters.getState().setSearch("test");
    useMembersFilters.getState().setDebouncedSearch("test");

    useMembersFilters.getState().resetFilters();

    const state = useMembersFilters.getState();
    expect(state.role).toBe("all");
    expect(state.status).toBe("all");
    expect(state.attending).toBe("true");
    expect(state.search).toBe("");
    expect(state.debouncedSearch).toBe("");
  });
});

describe("useHasActiveFilters", () => {
  afterEach(() => {
    useMembersFilters.getState().resetFilters();
  });

  it("returns false when all filters are at defaults", () => {
    const { result } = renderHook(() => useHasActiveFilters());
    expect(result.current).toBe(false);
  });

  it("returns true when role is changed", () => {
    useMembersFilters.getState().setRole("admin");
    const { result } = renderHook(() => useHasActiveFilters());
    expect(result.current).toBe(true);
  });

  it("returns true when status is changed", () => {
    useMembersFilters.getState().setStatus("active");
    const { result } = renderHook(() => useHasActiveFilters());
    expect(result.current).toBe(true);
  });

  it("returns true when attending is changed from default", () => {
    useMembersFilters.getState().setAttending("all");
    const { result } = renderHook(() => useHasActiveFilters());
    expect(result.current).toBe(true);
  });

  it("returns true when search has text", () => {
    useMembersFilters.getState().setSearch("nick");
    const { result } = renderHook(() => useHasActiveFilters());
    expect(result.current).toBe(true);
  });

  it("returns false after resetFilters", () => {
    useMembersFilters.getState().setRole("admin");
    useMembersFilters.getState().setSearch("test");
    useMembersFilters.getState().resetFilters();
    const { result } = renderHook(() => useHasActiveFilters());
    expect(result.current).toBe(false);
  });
});
