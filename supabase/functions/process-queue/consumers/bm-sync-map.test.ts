// @vitest-environment node
import { describe, expect, it } from "vitest";

import {
  hasRequiredFields,
  mapArtRow,
  mapCampRow,
  mapEventRow,
  mapRows,
  parseBmSyncMessage,
} from "./bm-sync-map";

describe("parseBmSyncMessage", () => {
  it("accepts a valid payload", () => {
    expect(parseBmSyncMessage({ type: "bm_sync", resource: "camp", year: 2026, retryCount: 0 })).toEqual({
      type: "bm_sync",
      resource: "camp",
      year: 2026,
      retryCount: 0,
    });
  });

  it("rejects a bad resource or year", () => {
    expect(() => parseBmSyncMessage({ resource: "mv", year: 2026 })).toThrow(/Invalid bm_sync resource/);
    expect(() => parseBmSyncMessage({ resource: "camp", year: 1999 })).toThrow(/Invalid bm_sync year/);
  });
});

describe("mapRows", () => {
  it("maps camp fields including accepting_campers default", () => {
    expect(
      mapCampRow({ uid: "c1", name: "Census", year: 2026, contact_email: "a@b.co" }, "t0"),
    ).toMatchObject({
      uid: "c1",
      name: "Census",
      year: 2026,
      contact_email: "a@b.co",
      accepting_campers: false,
      synced_at: "t0",
    });
  });

  it("maps event join keys from API field names to DB columns", () => {
    expect(
      mapEventRow(
        {
          uid: "e1",
          title: "Yoga",
          year: 2026,
          hosted_by_camp: "camp-uid",
          located_at_art: "art-uid",
        },
        "t0",
      ),
    ).toMatchObject({
      hosted_by_camp_uid: "camp-uid",
      located_at_art_uid: "art-uid",
    });
    expect(
      mapEventRow(
        {
          uid: "e1",
          title: "Yoga",
          year: 2026,
          hosted_by_camp: "camp-uid",
          located_at_art: "art-uid",
        },
        "t0",
      ).occurrence_set,
    ).toBeUndefined();
    expect(
      mapEventRow(
        {
          uid: "e1",
          title: "Yoga",
          year: 2026,
          occurrence_set: [{ start_time: "2026-08-25T06:00:00-07:00", end_time: "2026-08-25T07:00:00-07:00" }],
        },
        "t0",
      ).occurrence_set,
    ).toHaveLength(1);
    expect(JSON.parse(JSON.stringify(mapEventRow({ uid: "e1", title: "Yoga", year: 2026 }, "t0")))).not.toHaveProperty(
      "occurrence_set",
    );
  });

  it("maps art boolean defaults", () => {
    expect(mapArtRow({ uid: "a1", name: "Man", year: 2026 }, "t0")).toMatchObject({
      guided_tours: false,
      self_guided_tour_map: false,
      needs_volunteers: false,
    });
  });

  it("dispatches by resource", () => {
    const rows = mapRows("camp", [{ uid: "c1", name: "X", year: 2026 }], "t0");
    expect(rows).toHaveLength(1);
    expect(rows[0].uid).toBe("c1");
  });
});

describe("hasRequiredFields", () => {
  it("requires uid+year+name for camps and title for events", () => {
    expect(hasRequiredFields("camp", { uid: "c", year: 2026, name: "N" })).toBe(true);
    expect(hasRequiredFields("camp", { uid: "c", year: 2026 })).toBe(false);
    expect(hasRequiredFields("event", { uid: "e", year: 2026, title: "T" })).toBe(true);
    expect(hasRequiredFields("event", { uid: "e", year: 2026, name: "N" })).toBe(false);
  });
});
