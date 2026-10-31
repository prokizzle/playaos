import { createHash } from "node:crypto";

export const EVENTS_DEMO_FIXTURE_KEY = "events-sales-demo";
export const EVENTS_DEMO_FIXTURE_VERSION = "1";
const FIXTURE_NAMESPACE = Buffer.from("d8e90f585da75f6a9dd87df0cefb40f2", "hex");

/** UUIDs are stable across deployments and anchors; only event dates move with the anchor. */
export function fixtureUuid(name: string): string {
  const bytes = createHash("sha1").update(FIXTURE_NAMESPACE).update(name).digest().subarray(0, 16);
  bytes[6] = (bytes[6] & 0x0f) | 0x50;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = bytes.toString("hex");
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export interface DemoProfileSeed {
  key: string;
  firstName: string;
  lastName: string;
  orgKey: "harbor" | "camp-ember";
  role: "super_admin" | "member";
  authPersona?: "organizer" | "volunteer";
}

export interface DemoEventSeed {
  key: string;
  orgKey: "harbor" | "camp-ember";
  slug: string;
  name: string;
  startDate: string;
  endDate: string;
  timezone: string;
  preset: "membership" | "theme_camp";
  participantKeys: string[];
  completedRequirementKeys: string[];
  shiftSlots: number;
  shiftSignupKeys: string[];
}

export interface EventsDemoFixture {
  anchorDate: string;
  scenarioYear: number;
  organizations: Array<{ key: DemoProfileSeed["orgKey"]; name: string; slug: string; preset: DemoEventSeed["preset"] }>;
  profiles: DemoProfileSeed[];
  events: DemoEventSeed[];
}

function addDays(anchorDate: string, days: number): string {
  const date = new Date(`${anchorDate}T12:00:00.000Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export function createEventsDemoFixture(anchorDate: string): EventsDemoFixture {
  const parsed = new Date(`${anchorDate}T00:00:00.000Z`);
  if (
    !/^\d{4}-\d{2}-\d{2}$/.test(anchorDate) ||
    Number.isNaN(parsed.valueOf()) ||
    parsed.toISOString().slice(0, 10) !== anchorDate
  ) {
    throw new Error("Demo anchor date must be a real YYYY-MM-DD date");
  }

  const syntheticFirstNames = [
    "Aster",
    "Bramble",
    "Cedar",
    "Dahlia",
    "Elm",
    "Fable",
    "Garnet",
    "Hollis",
    "Indigo",
    "Jules",
    "Kepler",
    "Lumen",
    "Mica",
    "Nori",
    "Onyx",
    "Piper",
    "Quince",
    "Rumi",
    "Saffron",
    "Tansy",
    "Uma",
    "Vireo",
  ] as const;
  const profiles: DemoProfileSeed[] = [
    {
      key: "harbor-organizer",
      firstName: "Marlowe",
      lastName: "Quill",
      orgKey: "harbor",
      role: "super_admin",
      authPersona: "organizer",
    },
    {
      key: "harbor-volunteer",
      firstName: "Juniper",
      lastName: "Vale",
      orgKey: "harbor",
      role: "member",
      authPersona: "volunteer",
    },
    ...Array.from({ length: 22 }, (_, index) => ({
      key: `harbor-member-${String(index + 1).padStart(2, "0")}`,
      firstName: syntheticFirstNames[index] ?? "Member",
      lastName: `Demo${String(index + 1).padStart(2, "0")}`,
      orgKey: "harbor" as const,
      role: "member" as const,
    })),
    {
      key: "camp-organizer",
      firstName: "Marlowe",
      lastName: "Quill",
      orgKey: "camp-ember",
      role: "super_admin",
      authPersona: "organizer",
    },
    {
      key: "camp-shared-volunteer",
      firstName: "Juniper",
      lastName: "Vale",
      orgKey: "camp-ember",
      role: "member",
      authPersona: "volunteer",
    },
  ];

  const aParticipants = Array.from({ length: 10 }, (_, index) => `harbor-member-${String(index + 1).padStart(2, "0")}`);
  const bParticipants = [
    "harbor-volunteer",
    ...Array.from({ length: 5 }, (_, index) => `harbor-member-${String(index + 11).padStart(2, "0")}`),
  ];
  const campParticipant = ["camp-shared-volunteer"];
  const events: DemoEventSeed[] = [
    {
      key: "harbor-arts-weekend",
      orgKey: "harbor",
      slug: "community-arts-weekend",
      name: "Community Arts Weekend",
      startDate: addDays(anchorDate, 30),
      endDate: addDays(anchorDate, 32),
      timezone: "America/New_York",
      preset: "membership",
      participantKeys: aParticipants,
      completedRequirementKeys: aParticipants.slice(0, 7),
      shiftSlots: 4,
      shiftSignupKeys: aParticipants.slice(0, 3),
    },
    {
      key: "harbor-volunteer-day",
      orgKey: "harbor",
      slug: "neighborhood-volunteer-day",
      name: "Neighborhood Volunteer Day",
      startDate: addDays(anchorDate, 31),
      endDate: addDays(anchorDate, 31),
      timezone: "America/New_York",
      preset: "membership",
      participantKeys: bParticipants,
      completedRequirementKeys: ["harbor-volunteer", ...bParticipants.slice(1, 4)],
      shiftSlots: 3,
      shiftSignupKeys: bParticipants.slice(0, 2),
    },
    ...[
      ["camp-burning-man", "burning-man", "Burning Man"],
      ["camp-love-burn", "love-burn", "Love Burn"],
      ["camp-burning-flipside", "burning-flipside", "Burning Flipside"],
    ].map(([key, slug, name], index) => ({
      key,
      orgKey: "camp-ember" as const,
      slug,
      name: `${name} (Demo)`,
      startDate: addDays(anchorDate, 40 + index * 10),
      endDate: addDays(anchorDate, 42 + index * 10),
      timezone: "America/Chicago",
      preset: "theme_camp" as const,
      participantKeys: campParticipant,
      completedRequirementKeys: [],
      shiftSlots: 0,
      shiftSignupKeys: [],
    })),
  ];

  const harborEvents = events.filter((event) => event.orgKey === "harbor");
  const firstHarborEvent = harborEvents[0];
  const secondHarborEvent = harborEvents[1];
  if (
    !firstHarborEvent ||
    !secondHarborEvent ||
    new Date(firstHarborEvent.startDate).getUTCFullYear() !== new Date(secondHarborEvent.startDate).getUTCFullYear()
  ) {
    throw new Error("Harbor demo events must share a scenario year");
  }
  const scenarioYear = new Date(firstHarborEvent.startDate).getUTCFullYear();
  if (events.some((event) => new Date(event.startDate).getUTCFullYear() !== scenarioYear)) {
    throw new Error("Choose a demo anchor that keeps all synthetic events within one scenario year");
  }

  return {
    anchorDate,
    scenarioYear,
    organizations: [
      { key: "harbor", name: "Harbor Community Collective", slug: "demo-harbor-collective", preset: "membership" },
      { key: "camp-ember", name: "Camp Ember (Demo)", slug: "demo-camp-ember", preset: "theme_camp" },
    ],
    profiles,
    events,
  };
}
