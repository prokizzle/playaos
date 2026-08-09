import type { ShelterType } from "../../schema/packing-template";

export interface TemplateSourceItem {
  name: string;
  notes?: string;
  /** Omit for universal items. Most items are universal. */
  shelters?: ShelterType[];
  qty?: number;
  unit?: string;
  /** Required whenever the item asserts a number or a disputable claim. */
  source?: string;
  /** States a disagreement rather than resolving it. */
  contested?: string;
}

export interface TemplateSourceCategory {
  name: string;
  items: TemplateSourceItem[];
}

const SURVIVAL_GUIDE = "https://survival.burningman.org/survival-health-and-safety/survival/";
const BMSG_PDF = "https://survival.burningman.org/wp-content/uploads/2026/06/BMSG-2026-fin.pdf";
const SECURING = "https://burningman.org/black-rock-city/preparation/camping-tips/securing-your-structure/";
const GRAYWATER = "https://burningman.org/black-rock-city/preparation/camping-tips/gray-water/";
const RV_GUIDELINES = "https://burningman.org/black-rock-city/preparation/camping-tips/rvs";
const GENERATORS = "https://burningman.org/black-rock-city/preparation/camping-tips/generators/";

// Additional citations used to extend the verified spine below, drawn from the same
// docs/research/2026-08-08-packing/ reports (see each report's own reference list).
const WATER_GUIDE = "https://burningman.org/black-rock-city/preparation/camping-tips/water/";
const CDC_RESPIRATORS =
  "https://www.cdc.gov/niosh/ppe/php/community-respirators-masks/types-of-respirators-and-masks.html";
const AAD_SUNSCREEN = "https://www.aad.org/media/stats-sunscreen";
const PLAYA_FOOT = "https://burningman.org/black-rock-city/preparation/health-safety/playa-foot/";
const FIRST_AID = "https://burningman.org/black-rock-city/preparation/health-safety/first-aid-kit/";
const TENT_GUIDE = "https://burningtribe.com/html/tents.html";
const SURVIVING_BURNINGMAN_TENT = "https://www.survivingburningman.com/2017/07/24/burning-man-tent-set-up/";
const HEXAYURT_PROJECT = "https://steampunkworkshop.com/hexayurt-burning-man/";
const SHIFTPOD_EXPEDITION = "https://shiftpod.com/products/shiftpodx-expedition";
const SHIFTPOD_HORIZON = "https://shiftpod.com/products/shiftpodx-horizon";
const SHIFTPOD_UNOFFICIAL_MANUAL = "https://pod-community.github.io/shiftpod-unofficial-manual/all.pdf";
const HESSAIRE_1300_CFM = "https://hessaire.com/mobile-cooling/1300-cfm-mobile-cooler";
const WHYNTER = "https://whynter.com/product/whynter-arc-110wd-11000-btu-dual-hose-portable-ac/";
const CAR_CAMPING = "https://www.reddit.com/r/BurningMan/comments/1erocd2/car_camping/";
const BIKES_GUIDE = "https://survival.burningman.org/getting-around-brc/bicycles/";
const WHAT_TO_PACK = "https://survival.burningman.org/leave-no-trace/what-to-pack-and-what-to-leave-at-home/";
const BRC_MAP = "https://burningman.org/black-rock-city/black-rock-city-2026/2026-black-rock-city-plan/";
const GETTING_HELP = "https://survival.burningman.org/survival-health-and-safety/getting-help/";
const DARKWAD_LIGHTING =
  "https://www.reddit.com/r/BurningMan/comments/1ttavxx/what_are_your_anti_darkwad_lighting_suggestions/";

/**
 * The curated base list. Every entry traces to `docs/research/2026-08-08-packing/`.
 *
 * Where the research found no dependable source — Shiftpod 1 and 2 anchor, port, and
 * cooling specs are the documented example — the item says so and tells the reader to
 * verify the physical unit. An item asserting a number we cannot cite is worse than no item.
 */
export const PACKING_TEMPLATE_SOURCE: TemplateSourceCategory[] = [
  {
    name: "Water",
    items: [
      {
        name: "Water, 1.5 gallons per person per day",
        notes: "Official minimum, covering drinking, cooking, and washing. Bring more if you plan to shower.",
        // The quantity is per person per day, so it is expressed in the name and unit rather
        // than `qty`, which is a flat count. Do not put 1.5 in `qty` — it is an integer column.
        unit: "gallons/person/day",
        source: SURVIVAL_GUIDE,
      },
      { name: "Reusable water bottle", notes: "Carry it full whenever you leave camp.", source: SURVIVAL_GUIDE },
      {
        name: "New, food-safe containers for drinking and cooking water",
        notes:
          "Reserve new containers for drinking and cooking; reuse older containers only for wash and utility " +
          "water, and never store drinking water in a garbage bag.",
        source: WATER_GUIDE,
      },
      {
        name: "Bulk water storage, 1/2 liter to 55 gallons",
        notes:
          "Official water guidance lists bottles and jugs from a half liter up to 5 gallons, 6- and 7-gallon " +
          "containers, and 15-, 30-, and 55-gallon barrels. Store out of direct sun with caps loose when empty.",
        source: WATER_GUIDE,
      },
    ],
  },
  {
    name: "Dust & Weather",
    items: [
      { name: "Goggles", notes: "Sealed, for whiteouts. Bring a clear pair for night.", source: SURVIVAL_GUIDE },
      { name: "Particle dust mask", source: SURVIVAL_GUIDE },
      { name: "Rain gear", notes: "The 2023 rain event stranded the city; wet playa is impassable.", source: BMSG_PDF },
      { name: "Closed-toe footwear", source: SURVIVAL_GUIDE },
      {
        name: "NIOSH-approved N95 or P100 respirator",
        notes:
          "A tight-fitting N95 has a minimum 95% filtration efficiency; a loose bandana or cloth mask is not an " +
          "equivalent substitute.",
        source: CDC_RESPIRATORS,
      },
      {
        name: "Sunscreen, SPF 30 or higher",
        notes: "Broad-spectrum and water-resistant; reapply roughly every 2 hours or after sweating.",
        source: AAD_SUNSCREEN,
      },
      {
        name: "Warm layer for the overnight temperature swing",
        notes: "Daytime highs routinely exceed 100 F while nights can drop 50 degrees, with overnight lows in the 40s.",
        source: SURVIVAL_GUIDE,
      },
    ],
  },
  {
    name: "Health & Safety",
    items: [
      { name: "First aid kit", notes: "Extensive — there is no resupply.", source: SURVIVAL_GUIDE },
      {
        name: "Hand sanitizer, 60%+ alcohol",
        notes: "The official minimum alcohol content.",
        source: SURVIVAL_GUIDE,
      },
      { name: "Prescriptions in original containers", source: SURVIVAL_GUIDE },
      { name: "Sunscreen and sunglasses", source: SURVIVAL_GUIDE },
      {
        name: "Vinegar and water solution for playa foot",
        notes: "Playa dust is alkaline and cracks skin; a dilute vinegar rinse neutralizes it.",
        source: BMSG_PDF,
      },
      {
        name: "Confirm which vinegar-to-water ratio you're using",
        contested:
          "The dedicated Playa Foot page recommends 1/4 vinegar to 3/4 water, while the official first-aid " +
          "checklist instead lists vinegar mixed 1:4 with water. The two official pages do not agree on one " +
          "ratio — pick one, mark the container, and treat it as prevention only, not a cure for broken skin.",
        source: PLAYA_FOOT,
      },
      {
        name: "Day-bag first-aid kit",
        notes:
          "Smaller companion to the camp kit, carried on your person: moleskin, antiseptic wipes, bandages, " +
          "antibiotic cream, sunscreen, lip balm, and 1 pair of exam gloves.",
        source: FIRST_AID,
      },
      {
        name: "Camp first-aid kit tape and gauze",
        notes:
          "Official contents include 1 roll of 10-yard x 1-inch cloth tape plus 3x3 inch and 4x4 inch sterile " +
          "gauze pads, packaged in an airtight container.",
        source: FIRST_AID,
      },
    ],
  },
  {
    name: "Shelter & Setup",
    items: [
      {
        name: "Rebar caps or tennis balls",
        notes: "Uncapped rebar is an impalement hazard; exposed ends must be capped or marked.",
        shelters: ["tent", "hexayurt", "shiftpod"],
        source: SURVIVAL_GUIDE,
      },
      {
        name: "12-inch tent stakes",
        notes: "The official minimum length. Shorter stakes pull out of playa in wind.",
        shelters: ["tent", "hexayurt", "shiftpod"],
        source: SURVIVAL_GUIDE,
      },
      {
        name: "Under-tent footprint",
        notes: "If used, keep it inside the tent outline — an oversized edge collects water.",
        shelters: ["tent"],
        source: SECURING,
        contested:
          "Sources disagree. Surviving Burning Man argues against a tarp — one more item to carry, and a loose " +
          "edge traps water and dust. Community gear advice favors a fitted footprint to protect the floor from " +
          "abrasion and moisture. A footprint kept inside the perimeter is the compromise both sides accept. " +
          "This is not a universal Burning Man rule.",
      },
      { name: "Ratchet straps or tie-down rope", shelters: ["tent", "hexayurt", "shiftpod"], source: SECURING },
      {
        name: "Shiftpod spar repair kit and spare tie lines",
        notes: "The SP3 manual documents spar repair; carry gloves and dust protection for fiberglass.",
        shelters: ["shiftpod"],
        source: SHIFTPOD_UNOFFICIAL_MANUAL,
      },
      {
        name: "Verify your Shiftpod's A/C port before buying ducting",
        notes:
          "Only the SP3 is well documented. No dependable anchor, port, or cooling spec was found for the SP1 or " +
          "SP2, so measure your own unit rather than trusting a model name. Do not force a hose through fabric " +
          "without reinforcing the opening.",
        shelters: ["shiftpod"],
        source: SHIFTPOD_UNOFFICIAL_MANUAL,
      },
      {
        name: "Evaporative (swamp) cooler",
        notes:
          "Roughly 1,300 CFM at about 85 W is the commonly paired size. Put the intake outside and leave a relief " +
          "opening — a sealed shelter accumulates the humidity it adds.",
        shelters: ["shiftpod", "tent", "hexayurt"],
        source: HESSAIRE_1300_CFM,
      },
      {
        name: "Hexayurt tape and spare panels",
        shelters: ["hexayurt"],
        source: SECURING,
      },
      {
        name: "Grey water tank capacity plan",
        notes: "Dumping grey water on playa is prohibited; know your tank size and the pumping service schedule.",
        shelters: ["rv", "trailer"],
        source: RV_GUIDELINES,
      },
      {
        name: "Generator and fuel",
        notes: "Sized for your cooling load. Observe the camp's quiet hours and exhaust direction.",
        shelters: ["rv", "trailer", "van"],
        source: GENERATORS,
      },
      {
        name: "Window shade and reflective covers",
        notes: "A parked vehicle becomes an oven; interior temperature is the main failure mode here.",
        shelters: ["car", "truck", "van"],
        source: SECURING,
      },
      {
        name: "Portable shower with grey water collection",
        notes: "Non-RV washing still has to collect and pack out its water.",
        shelters: ["tent", "hexayurt", "shiftpod", "car", "truck", "van"],
        source: GRAYWATER,
      },
      {
        name: "Shade structure",
        notes: "Reflective insulation is not a substitute for shade.",
        source: SURVIVAL_GUIDE,
      },
      {
        name: "Doormat or turf mat at the tent entrance",
        shelters: ["tent"],
        notes: "Keeps playa dust off the floor at the door; remove shoes before entering.",
        source: TENT_GUIDE,
      },
      {
        name: "Spare tent poles and seam repair tape",
        shelters: ["tent"],
        notes: "Poles and mesh commonly fail under playa wind and packing stress; carry field-repairable spares.",
        source: SURVIVING_BURNINGMAN_TENT,
      },
      {
        name: "Twelve 4-by-8-foot hexayurt panels",
        shelters: ["hexayurt"],
        notes:
          "A classic H12 build uses twelve 4-by-8-foot foam panels: six remain as walls and six are cut " +
          "diagonally into roof triangles.",
        source: HEXAYURT_PROJECT,
      },
      {
        name: "Spare bifilament and foil seam tape for the hexayurt",
        shelters: ["hexayurt"],
        notes:
          "Documented failure mode: tape can fail after about a week in hot sun and flake into MOOP. Carry a " +
          "sharp knife and replacement door and window fasteners too.",
        source: HEXAYURT_PROJECT,
      },
      {
        name: "SHIFTPODX Expedition A/C port (20x14 in)",
        shelters: ["shiftpod"],
        notes:
          "The current Expedition model documents a 20x14 inch A/C port. No dependable port size was found for " +
          "the SP1, SP2, or Mini — measure the physical opening before buying ducting.",
        source: SHIFTPOD_EXPEDITION,
      },
      {
        name: "SHIFTPODX Horizon A/C port (20x12 in)",
        shelters: ["shiftpod"],
        notes:
          "The current Horizon model documents a 20x12 inch A/C port. No dependable port size was found for the " +
          "SP1, SP2, or Mini — measure the physical opening before buying ducting.",
        source: SHIFTPOD_HORIZON,
      },
      {
        name: "SP3 anchor hardware: 6 corner and 6 mid-wall tie points",
        shelters: ["shiftpod"],
        notes:
          "The SP3 manual documents six corner grommets, six mid-wall tie points, six 12-inch steel stakes, and " +
          "twelve tie lines. No dependable SP1/SP2 anchor count was found — count and test your own unit's points.",
        source: SHIFTPOD_UNOFFICIAL_MANUAL,
      },
      {
        name: "Fully dry the Shiftpod before packing",
        shelters: ["shiftpod"],
        notes:
          "Moisture can remain in the inner insulation layers even when the outer fabric feels dry. Ventilate " +
          "and check the floor before folding it up.",
        source: SHIFTPOD_UNOFFICIAL_MANUAL,
      },
      {
        name: "Compressor A/C sized and tested before playa",
        shelters: ["shiftpod", "rv", "trailer", "van"],
        notes:
          "A commonly cited example is an 11,000-BTU dual-hose unit rated up to 1,040 W. Running that nameplate " +
          "load continuously for a week is roughly 175 kWh — test the exact A/C and generator combination at " +
          "home rather than sizing from a guess.",
        source: WHYNTER,
      },
      {
        name: "Leveling and chocking kit",
        shelters: ["rv", "trailer"],
        notes:
          "Needed before opening slides or awnings; a trailer also needs a hitch lock, wheel chocks, and " +
          "stabilizer jacks.",
        source: RV_GUIDELINES,
      },
      {
        name: "Pump-truck access plan",
        shelters: ["rv", "trailer"],
        notes:
          "Official pump trucks run 9am-9pm, require someone at camp, take cash only, and carry a hose that " +
          "reaches up to 30 feet — know your tank sizes and keep the hookup accessible.",
        source: RV_GUIDELINES,
      },
      {
        name: "Reflective window covers and vent screens",
        shelters: ["van", "car", "truck"],
        notes:
          "A parked vehicle becomes a heat bank that stays hot after sunset; cover windows and vents and add a " +
          "low-power 12-V fan rather than counting on the engine A/C.",
        source: CAR_CAMPING,
      },
      {
        name: "Long rebar versus short stakes for anchors",
        shelters: ["tent", "hexayurt", "shiftpod"],
        contested:
          "The Survival Guide's compact checklist lists 12-inch stakes, while the structure guidance and " +
          "experienced tent guides describe 3-foot #4 rebar for large tents, tarps, and high-load structures. " +
          "These are not strictly contradictory — use the shortest anchor that matches the load, soil, and " +
          "geometry, but do not rely on light factory stakes for a large roof or shade structure.",
        source: SECURING,
      },
    ],
  },
  {
    name: "Lighting & Visibility",
    items: [
      {
        name: "Personal lights (EL wire or LED)",
        notes: "Unlit people at night are a documented collision hazard.",
        source: SURVIVAL_GUIDE,
      },
      { name: "Bike lights, front and rear", source: SURVIVAL_GUIDE },
      { name: "Headlamp with spare batteries", source: SURVIVAL_GUIDE },
      {
        name: "Programmable LED body lights",
        notes:
          "Veterans favor cheap, controllable LEDs for detection; treat EL wire as decorative rather than the " +
          "only headlight or tail light.",
        source: DARKWAD_LIGHTING,
      },
      {
        name: "Waterproof bag for electronics",
        notes: "Cover or protect electronics during rain; carry a dedicated waterproof bag rather than a pocket.",
        source: SURVIVAL_GUIDE,
      },
    ],
  },
  {
    name: "Camp & Cleanup",
    items: [
      {
        name: "Five-gallon bucket with lid and liners",
        notes: "Emergency toilet and general utility.",
        qty: 1,
        source: SURVIVAL_GUIDE,
      },
      { name: "Garbage and recycling bags", source: SURVIVAL_GUIDE },
      { name: "Portable ashtray", source: SURVIVAL_GUIDE },
      { name: "Duct tape", source: SURVIVAL_GUIDE },
      {
        name: "ABC fire extinguisher",
        notes: "One central and visible per camp, plus one in each camper or trailer.",
        source: SURVIVAL_GUIDE,
      },
      { name: "Camp marker (flag or banner)", source: SURVIVAL_GUIDE },
      {
        name: "MOOP bag for deep playa",
        notes:
          "Carry one from camp to deep playa for anything you or others drop; ash and cigarette butts count as MOOP too.",
        source: WHAT_TO_PACK,
      },
      {
        name: "Handled MOOP collection jug",
        notes: "Use a handled jug, such as an old milk or water jug, to collect MOOP around camp daily.",
        source: WHAT_TO_PACK,
      },
      {
        name: "Secondary fuel containment",
        notes:
          "Keep stove or generator fuel in a bin or kiddie pool and never place containers directly on the playa, even temporarily.",
        source: WHAT_TO_PACK,
      },
      {
        name: "Graywater evapotron or approved evaporation system",
        notes:
          "Contain all shower graywater — none should hit the playa. A Burner-built evapotron can evaporate " +
          "collected graywater in the dry air; do not use an open evaporation pond.",
        source: GRAYWATER,
      },
    ],
  },
  {
    name: "Bike",
    items: [
      {
        name: "Working bicycle",
        notes: "Cruiser or mountain bike; playa dust destroys fine drivetrains.",
        source: SURVIVAL_GUIDE,
      },
      { name: "Bike lock with identifying tag", source: SURVIVAL_GUIDE },
      { name: "Tube patch kit, pump, and spare tubes", source: SURVIVAL_GUIDE },
      {
        name: "Fat-tire cruiser or mountain bike",
        notes:
          "Playa favors a mountain bike or single-speed beach cruiser with fat tires; thin road-bike tires and " +
          "cable brakes or gears are quickly disabled by dust.",
        source: BIKES_GUIDE,
      },
      {
        name: "Spare tube matched to your tire size",
        notes:
          "Carry a spare tube matched to your tire's diameter and valve, plus a pump, levers, and patches — the " +
          "official guidance does not state a universal spare-tube count.",
        source: BIKES_GUIDE,
      },
    ],
  },
  {
    name: "Admin",
    items: [
      { name: "Ticket and photo ID", source: SURVIVAL_GUIDE },
      { name: "Spare car keys", source: SURVIVAL_GUIDE },
      { name: "Battery or solar AM/FM radio", notes: "For BMIR emergency broadcasts.", source: SURVIVAL_GUIDE },
      {
        name: "Printed 2026 Black Rock City map",
        notes:
          "Download, save, and print the official city map before leaving cell service, and write a camp " +
          "meeting point on the paper copy.",
        source: BRC_MAP,
      },
      {
        name: "Emergency contact card (911@burningman.org)",
        notes:
          "Cell service is unreliable on playa; the official emergency contact is 911@burningman.org, relayed " +
          "to Black Rock Rangers who are available 24/7.",
        source: GETTING_HELP,
      },
    ],
  },
];
