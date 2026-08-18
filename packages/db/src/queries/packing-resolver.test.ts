import { describe, expect, it } from "vitest";

import { type ResolverInput, resolvePackingList } from "./packing-resolver";

function baseItem(over: Partial<ResolverInput["base"][number]> = {}) {
  return {
    slug: "shelter-setup/rebar-caps",
    category: "Shelter & Setup",
    name: "Rebar caps",
    notes: "Cap exposed rebar.",
    shelters: [] as string[],
    qty: null,
    unit: null,
    source: null,
    contested: null,
    sortOrder: 0,
    ...over,
  };
}

function input(over: Partial<ResolverInput> = {}): ResolverInput {
  return {
    base: [baseItem()],
    campAdds: [],
    personalAdds: [],
    hiddenByOrg: new Set<string>(),
    hiddenByUser: new Set<string>(),
    statusBySlug: new Map<string, string>(),
    shelter: null,
    ...over,
  };
}

describe("resolvePackingList", () => {
  it("returns base items when nothing overrides them", () => {
    const out = resolvePackingList(input());
    expect(out.map((i) => i.slug)).toEqual(["shelter-setup/rebar-caps"]);
    expect(out[0].layer).toBe("global");
  });

  it("drops an item the org hid", () => {
    const out = resolvePackingList(input({ hiddenByOrg: new Set(["shelter-setup/rebar-caps"]) }));
    expect(out).toEqual([]);
  });

  it("drops an item the user hid", () => {
    const out = resolvePackingList(input({ hiddenByUser: new Set(["shelter-setup/rebar-caps"]) }));
    expect(out).toEqual([]);
  });

  it("prefers a personal note over a camp note over the base note", () => {
    const out = resolvePackingList(
      input({
        campAdds: [{ ...baseItem({ notes: "Camp supplies rebar." }), overridesSlug: "shelter-setup/rebar-caps" }],
        personalAdds: [
          { ...baseItem({ notes: "Mine are in the red bin." }), overridesSlug: "shelter-setup/rebar-caps" },
        ],
      }),
    );
    expect(out).toHaveLength(1);
    expect(out[0].notes).toBe("Mine are in the red bin.");
  });

  it("falls back to the camp note when the person set none", () => {
    const out = resolvePackingList(
      input({
        campAdds: [{ ...baseItem({ notes: "Camp supplies rebar." }), overridesSlug: "shelter-setup/rebar-caps" }],
      }),
    );
    expect(out[0].notes).toBe("Camp supplies rebar.");
  });

  it("never lets an override change the base item's name", () => {
    // The name is what the slug encodes. Letting it drift breaks the join that
    // status and hides depend on.
    const out = resolvePackingList(
      input({
        campAdds: [{ ...baseItem({ name: "Something else" }), overridesSlug: "shelter-setup/rebar-caps" }],
      }),
    );
    expect(out[0].name).toBe("Rebar caps");
  });

  it("includes camp and personal adds that override nothing", () => {
    const out = resolvePackingList(
      input({
        campAdds: [{ ...baseItem({ slug: "camp:1", name: "Shade shift" }), overridesSlug: null }],
        personalAdds: [{ ...baseItem({ slug: "me:1", name: "Duct collar" }), overridesSlug: null }],
      }),
    );
    expect(out.map((i) => i.name).sort()).toEqual(["Duct collar", "Rebar caps", "Shade shift"]);
    expect(out.find((i) => i.slug === "camp:1")?.layer).toBe("camp");
    expect(out.find((i) => i.slug === "me:1")?.layer).toBe("personal");
  });

  it("keeps an untagged item under any shelter filter", () => {
    const out = resolvePackingList(input({ shelter: "shiftpod" }));
    expect(out).toHaveLength(1);
  });

  it("keeps an item tagged for the caller's shelter", () => {
    const out = resolvePackingList(
      input({ base: [baseItem({ shelters: ["shiftpod", "tent"] })], shelter: "shiftpod" }),
    );
    expect(out).toHaveLength(1);
  });

  it("excludes an item tagged only for other shelters", () => {
    const out = resolvePackingList(input({ base: [baseItem({ shelters: ["rv"] })], shelter: "shiftpod" }));
    expect(out).toEqual([]);
  });

  it("applies no shelter filter when the caller's shelter is unknown", () => {
    // Unknown must mean "show everything", not "show only universal items" —
    // silently hiding shelter gear from someone we could not classify is the
    // worse failure.
    const out = resolvePackingList(input({ base: [baseItem({ shelters: ["rv"] })], shelter: null }));
    expect(out).toHaveLength(1);
  });

  it("attaches status by slug", () => {
    const out = resolvePackingList(input({ statusBySlug: new Map([["shelter-setup/rebar-caps", "packed"]]) }));
    expect(out[0].status).toBe("packed");
  });

  it("reports null status for an item the user has not touched", () => {
    expect(resolvePackingList(input())[0].status).toBeNull();
  });

  it("carries sourceList through for a base item, from the input object to the resolved output", () => {
    const out = resolvePackingList(input({ base: [baseItem({ sourceList: "community" })] }));
    expect(out[0].sourceList).toBe("community");
  });

  it("leaves sourceList absent for camp and personal adds", () => {
    const out = resolvePackingList(
      input({
        campAdds: [{ ...baseItem({ slug: "camp:1", name: "Shade shift" }), overridesSlug: null }],
        personalAdds: [{ ...baseItem({ slug: "me:1", name: "Duct collar" }), overridesSlug: null }],
      }),
    );
    expect(out.find((i) => i.slug === "camp:1")?.sourceList).toBeUndefined();
    expect(out.find((i) => i.slug === "me:1")?.sourceList).toBeUndefined();
  });

  it("attaches per-user member notes without replacing item notes", () => {
    const out = resolvePackingList(
      input({
        memberNotesBySlug: new Map([["shelter-setup/rebar-caps", "Got mine in the red bin."]]),
      }),
    );
    expect(out[0].notes).toBe("Cap exposed rebar.");
    expect(out[0].memberNotes).toBe("Got mine in the red bin.");
  });
});
