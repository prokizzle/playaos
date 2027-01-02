# Project Glossary

> Single source of truth for domain terminology. Use these terms consistently in code,
> UI copy, documentation, and conversation. When in doubt, check here first.
>
> *Inspired by The Pragmatic Programmer's project glossary.*

---

## Planned event operations vocabulary

The following terms describe the approved target in [ADR-128](decisions/128-canonical-organization-events-and-participation.md); existing camp-year behavior remains until migration/cutover.

| Term | Definition |
|------|------------|
| **Organization** | Enduring tenant with its own people, assets and authority. A camp persists when it attends different festivals. Formal nonprofit legal status is independent of this software boundary. |
| **Operational Event** | One organization's dated operation, such as its camp at Burning Man, Love Burn or Burning Flipside, or a nonprofit's volunteer day. Has its own participation, preparation, dues, shifts and logistics. In event operations UI, simply “event.” |
| **Festival Edition** | Public contextual gathering at which an organization operates. It is not a shared private roster, parent tenant or access grant. |
| **Participation** | A person's event-specific registration/approval and attendance intent, distinct from their organization profile or admin role. |
| **Participant** | General event-domain term. Camp UI continues to say member; nonprofit UI may say volunteer/attendee according to context. |
| **Event Phase** | Explicit dated stage such as setup, main activity or teardown; avoids fixed festival dates. |
| **Event Requirement** | A preparation obligation for one event, with its own content/version and completion evidence. An acknowledgment is not automatically a legal signature. |
| **Main Event** | The one event a camp year maps to through its `legacy_camp_year_details` row (`findMainEvents`). A year with no such row, or with several, has no main event. Annual writes mirror onto it, and annual readers that still read by year read its participation. |
| **Annual Compatibility Mirror** | `camp_years` and `member_camp_years`, kept only as a copy derived from each year's main event for the annual-only readers that remain (ADR-132). Event participation is the authority. Only the sanctioned writers, which flag their transaction with `playaos.legacy_mirror`, write the mirror; guard triggers reject any other write. Never read it to choose an operating context. |

## The Camp

| Term | Definition |
|------|-----------|
| **Camp Year** | An annual instance of the camp. States: `planning` → `active` → `finalized`. At most one is active. Starting the next year after a close makes it active. |
| **Pre-Event** | Planning phase before the camp physically begins. |
| **Build Week** | The week before the main event when infrastructure is constructed on-site. |
| **Burn Week** | The main event week. (Burning Man terminology.) |
| **Strike** | Post-event teardown and cleanup. Not a labor strike — this is Burning Man terminology for dismantling the camp. |
| **Playa** | The desert surface at Black Rock City. Used in field names like `playaName` and `onPlayaAddress`. Refers to the physical event location. |
| **Mutant Vehicle** | An officially registered mobile art vehicle (often called an art car) in the Burning Man reference API; resource key `mv`. Distinct from camp-owned shelter or vehicle-pass records. |
| **Summer Camp** | A separate multi-day event outside the main Burning Man camp, at a different location. Has its own RSVPs, tasks, and payment tracking. |

## People & Roles

| Term | Definition |
|------|-----------|
| **Applicant** | A person who has submitted an application but has not yet been approved. Not yet a member. |
| **Member** | An approved camp participant. The canonical term in camp UI; general event UI uses its appropriate volunteer/attendee label. |
| **Admin** | A camp administrator who manages members, payments, schedules, and operations. |
| **Super Admin** | Highest privilege level, typically camp leadership. Can do everything an admin can, plus manage other admins. |
| **Interviewer** | An admin assigned to conduct a vibe check with an applicant. |
| **Profile** | The database record for a person (members table). Contains name, contact info, dietary needs, etc. Distinct from "account" (auth). |

## Application Workflow

| Term | Definition |
|------|-----------|
| **Application** | A formal submission by a prospective member. Contains background, experience, shelter preferences. |
| **Vibe Check** | The informal name for an applicant interview. Evaluates cultural fit. The database uses "interview" but camp culture says "vibe check." Prefer "vibe check" in UI copy, "interview" in code/schema. |
| **Waitlist** | Applicants awaiting space, not yet approved. Not rejected: they'll be admitted if room opens. An application can be waitlisted (`applications.status = waitlisted`), and a participant can be on one event's waitlist (`event_participations.status = waitlisted`). Approving an event-waitlisted applicant confirms them when the event has a free seat; when it is full the approval is refused with `EVENT_FULL`. |
| **Application Status** | Lifecycle: `draft` → `pending` → `invite_sent` → `interview_scheduled` → `interviewed` → `approved` / `rejected` / `waitlisted` |

## Membership & Dues

| Term | Definition |
|------|-----------|
| **Dues** | What a member owes. The obligation. Types: `base_dues`, `rv_30amp`, `rv_50amp`, `donation`, etc. |
| **Fee Tier** | A pricing level for a given camp year (e.g., Standard, Supporter, Patron). Defines how much dues cost. |
| **Fee Assignment** | The specific tier assigned to a member for a year. Links a person to a price. |
| **Pricing Window** | A time-bound price within a tier (early bird, regular, late). Same tier can cost different amounts depending on when you pay. |
| **Scholarship** | Financial aid that reduces or eliminates dues. States: `assigned` → `used` / `expired`. |
| **Discount Code** | A promotional code for fee reduction. Distinct from scholarships (codes are self-serve, scholarships are assigned). |
| **Payment Status** | States: `pending` → `paid` / `overdue` / `cancelled` |
| **Active-Year Ledger** | A base-dues ledger that drives membership: each event of the org's active camp year, or that year's annual ledger. A member becomes `active` when any one is paid, and a refund demotes them only when none is (ADR-128 amendment). A payment toward any other ledger is recorded but changes no profile status. |
| **Void** | An admin's reversal of a manual payment recorded by mistake, such as a bounced check. No money moves: a negative payment and dues line nets the payment's remaining balance out, and the original stays on record. Distinct from a **Refund**, which returns money. Only manual payments can be voided; a Givebutter or Crowded payment is refunded through its provider. |
| **Givebutter** | Third-party payment platform used for collecting dues and donations. Integrated via embeddable widgets. |

## Shelter & Accommodation

| Term | Definition |
|------|-----------|
| **Shelter** | Any physical dwelling at camp. The generic term — covers RVs, tents, vehicles, and structures. Never "housing" or "accommodation" in code. |
| **Shelter Type** | Categories: `rv`, `shiftpod`, `tent`, `hexayurt`, `car`, `truck`, `van`, `trailer`, `other` |
| **RV Amperage** | Electrical service level for RVs: 30-amp or 50-amp. Affects dues (different RV fee tiers). |
| **Shelter Assignment** | Links a member to a shelter. Tracks owner vs. guest. Status: `pending` → `confirmed` / `invited` → `declined`. |
| **Shelter Owner** | The person who created the shelter listing. Can invite others (shelter mates) to share it. |

## Shifts & Labor

| Term | Definition |
|------|-----------|
| **Shift** | A scheduled work period. Has a type, date, time, and capacity. |
| **Shift Type** | Category of work (kitchen, setup, breakdown, etc.). Defined per org. |
| **Shift Assignment** | An admin assigning a member to a specific shift. Distinct from signup. |
| **Shift Signup** | A member volunteering for an available shift. Self-service. |

See [Shifts developer guide](guides/shifts.md) for workflow, API, and implementation details.

## Ticketing

| Term | Definition |
|------|-----------|
| **Ticket** | A Burning Man event entry ticket. The camp doesn't sell these — members acquire them independently. |
| **Ticket Status** | Where a member stands: `have_ticket`, `need_ticket`, `step_enrolled`, `low_income_approved` |
| **STEP** | **S**ecure **T**icket **E**xchange **P**rogram. Burning Man's official waitlist/transfer system for sold-out tickets. |

## Documents & Waivers

| Term | Definition |
|------|-----------|
| **Document** | A required form (waiver, agreement, liability release) that members must sign. |
| **Document Signature** | A digital signature record. Proves a member has signed a specific document. |
| **Document Reminder** | Automated nudge sequence: `initial` → `7day` → `3day` → `1day` → `overdue` |

## Logistics & Transport

| Term | Definition |
|------|-----------|
| **Caravan** | An organized group travel arrangement. Multiple vehicles traveling together to/from the event. |
| **Rideshare** | Ride coordination between members. Has two sides: offers (drivers) and requests (passengers). |
| **Transport Mode** | How a member gets to the event: `personal_vehicle`, `rv`, `burner_bus`, `rideshare`, `burner_air`, `private_plane`, `other` |

## Communication

| Term | Definition |
|------|-----------|
| **Broadcast** | A bulk email sent to a segment of members. Distinct from transactional emails (which are triggered by actions). |
| **Transactional Email** | An email triggered by a specific action (shift assignment, payment confirmation, document reminder). Has per-recipient data or attachments. |
| **Email Template** | The React Email component that defines an email's layout and copy. |
| **Email Base** | Shared header/footer content for all emails. |

## Inventory & Equipment

| Term | Definition |
|------|-----------|
| **Inventory Item** | A physical camp asset (tools, kitchen gear, power equipment, decor). Tracked across years. |
| **Inventory Location** | Where an item is stored: `container_b1`/`b2`/`b3`, `chilly`, `storage_unit`, `personal`, `onsite`, `offsite` |
| **Bike Rental** | A member gets a bike for the event. Two models exist, so say which one you mean. **In-house:** camp-owned bikes checked out to members, tracked via check-in/check-out log with a waiver requirement (the `/bikes` fleet). **Vendor:** a **Bike Rental Request** to **DustJunkie**, for camps that have it switched on. |
| **DustJunkie** | An outside bike-rental company (Dust Junkie LLC) that some camps send members to. It owns the bikes, prices, reservations and payment. A camp opts in per camp. PlayaOS relays reservation requests and reads reservations back, but stores neither. Not the in-house fleet. |
| **Bike Rental Request** | A member's request to rent a DustJunkie bike for themselves, sent after they accept DustJunkie's rental agreement and waiver. It stays pending until DustJunkie confirms availability and collects payment offline. Not stored in PlayaOS, and not the same thing as an in-house bike rental row. |

## Operations & Finance

| Term | Definition |
|------|-----------|
| **Task** | An operational work item (not a shift). Has phase, priority, status, and team assignment. |
| **Task Team** | The department responsible: `infrastructure`, `kitchen`, `power`, `water`, `entertainment`, `logistics`, `placement`, `general`, `lounge` |
| **Budget Item** | An individual expense line item, categorized by department. |
| **Vendor** | An external service provider (power, water, sanitation, rentals, food). |
| **Admin Team** | An internal committee/department. Members have roles: `lead` or `member`. |

## Check-in & Tracking

| Term | Definition |
|------|-----------|
| **Check-in** | Recording a member's arrival or departure on-site. |
| **Check-in Type** | Purpose of check-in: `placement`, `donation`, `lnt`, `general` |
| **LNT** | **L**eave **N**o **T**race. Environmental principle central to Burning Man — the site must be restored to its original condition. |

## Technical Terms

| Term | Definition |
|------|-----------|
| **Resend** | Transactional email service. All API calls go through the rate-limited `enqueueResend()` queue. |
| **Crowded** | Banking-enabled dues/payment provider. See [Crowded integration developer guide](guides/crowded-integration.md). |
| **Givebutter Widget** | Embedded payment form from Givebutter, used for dues collection. |
| **Camp Consumer App** | A camp's own website or mobile app in `apps/`, built only on the published `@playaos/*` contracts and marked with `"playaos": {"campConsumer": …}` in its `package.json`. CI discovers these apps; see [ADR-139](decisions/139-camp-consumer-registry-and-reference-templates.md). |
| **Camp Site Template** | `apps/camp-site-template`: a generic, rebrandable Next.js camp website ("Example Camp") that camps fork. Also serves the backend the Camp Mobile Template reads through. |
| **Camp Mobile Template** | `apps/camp-mobile-template`: a generic, rebrandable Expo member app ("Example Camp"). Reads camp data through a deployed Camp Site Template with the member's own token. |
| **Org API Key** | Server-only `pk_live_…` key that acts for a whole camp on `/api/v1`. Never in a browser or mobile bundle. |
| **Camp Key** | Browser-safe `pk_live_…` key for the embed API and `<playaos-*>` elements, limited to its allowlisted origins. |
| **Member Token** | A signed-in member's PlayaOS access token, sent with an org API key in `X-PlayaOS-Member-Token` so a request acts as that member. |

---

## Preferred Usage

When multiple words could describe the same thing, use the canonical term:

| Use this | Not this | Context |
|----------|----------|---------|
| member | user, participant, camper | Referring to approved camp participants |
| applicant | candidate, prospect | Someone in the application process |
| shelter | housing, accommodation, structure | Any dwelling at camp |
| vibe check | interview (in UI copy) | The applicant evaluation meeting |
| interview | vibe check (in code/schema) | Database columns and variable names |
| dues | fees (when referring to what's owed) | The member's financial obligation |
| fee tier | pricing tier, membership level | The pricing structure |
| shift | task (for scheduled labor) | Time-bound work assignments |
| task | to-do, work item | Operational work items (not time-bound like shifts) |
| broadcast | blast, bulk email, campaign | Mass email sends |
| strike | teardown, breakdown (in event context) | Post-event dismantling |
| check-in | checkin, check in | Hyphenated in UI, `checkin` in code |

---

*Last updated: 2026-12-26. Update this file when new domain concepts are introduced or terminology decisions are made.*
