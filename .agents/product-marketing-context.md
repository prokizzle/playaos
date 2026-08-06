# Product Marketing Context

*Last updated: 2026-03-07*

## Product Overview
**One-liner:** The operating system for Burning Man theme camps.
**What it does:** PlayaOS is a multi-tenant SaaS platform that replaces the spreadsheets, Google Forms, and group chats that camp leads use to run a Burning Man theme camp. It handles the full member lifecycle — applications, approvals, dues collection, shift scheduling, logistics, documents, and real-time check-in.
**Product category:** Camp management software / community membership platform
**Product type:** SaaS, self-serve
**Business model:** Free. `PLANS` in `packages/db/src/plans.ts` defines three tier ids (`free`, `camp`, `network`) but they are identical — every one is `priceMonthly: 0` with `POSITIVE_INFINITY` members/admins/camps/broadcasts and the same feature flags. The product became free in #1424. There is no paid tier, no member cap, and no payment flow; do not describe one in copy. (The tiers named here previously — Pro, Scale, and a 25-member free cap — never matched the code.)

## Target Audience
**Target companies:** Burning Man theme camps — volunteer-run communities of 20–200+ people that camp together at Burning Man each year.
**Decision-makers:** Camp leads / camp organizers (the person who "runs" the camp — coordinates membership, logistics, and finances).
**Primary use case:** Replace the pile of spreadsheets, Google Forms, and group texts with one platform to run the whole camp.
**Jobs to be done:**
- "Help me get members applied, approved, and paid without drowning in emails"
- "Give me a single place to see who's coming, who's paid, and who hasn't signed"
- "Stop me from re-building camp tools from scratch every year"
**Use cases:** Member applications with vibe checks, dues collection with fee tiers and scholarships, shift scheduling with self-serve signups, document signing with automated reminders, logistics (caravans, shelter assignments, arrival tracking), headcount reports.

## Personas
| Persona | Cares about | Challenge | Value we promise |
|---------|-------------|-----------|------------------|
| Camp Lead / Organizer | Getting it all done without burning out | Juggling 100 tasks across too many tools | One platform, everything visible at a glance |
| Camp Co-lead / Admin | Coordinating their area (shifts, logistics, etc.) | No visibility into what others are doing | Shared dashboard, role-scoped access |
| Camp Member | Knowing what they need to do and when | Buried in emails, missed deadlines | Clear member portal, self-serve tasks |

## Problems & Pain Points
**Core problem:** Running a theme camp is a volunteer second job. The "tech stack" is a mess of spreadsheets, Google Forms, Venmo requests, and long email threads — and it gets rebuilt from scratch every year.
**Why alternatives fall short:**
- Generic tools (Airtable, Google Sheets) require constant custom setup and break under real camp complexity
- No tool is purpose-built for the Burning Man camp context (vibe checks, playa nicknames, build week logistics)
- Previous year's data lives in someone's Drive folder or their head
**What it costs them:** 10–20+ hours/year of manual data wrangling; dropped balls on payments and signups; burned out leads who quit
**Emotional tension:** "I love this community but I dread running it" / "Every year I say we'll be more organized"

## Competitive Landscape
**Direct:** None known — no purpose-built Burning Man camp management tool exists.
**Secondary (generic tools):**
- Google Sheets/Airtable — free but require full custom setup, no camp-specific features
- Mailchimp/Brevo — good for emails, nothing else
- Eventbrite — event ticketing only, no member management
**Indirect:**
- "Just wing it" / status quo — the default; inertia is the real competitor

## Differentiation
**Key differentiators:**
- Only tool purpose-built for Burning Man theme camps
- Full lifecycle in one platform (apply → approve → pay → shift → logistics → check-in)
- Multi-tenant with per-camp subdomains and branding
- Built by camp leads who ran a real 50+ person camp for years
**How we do it differently:** Every feature maps to a real camp workflow, not a generic use case.
**Why that's better:** Zero setup for camp-specific concepts (vibe checks, playa nicknames, build week check-in)
**Why customers choose us:** "It just works for how we actually run camp"

## Objections
| Objection | Response |
|-----------|----------|
| "We already have our system" | Setup takes minutes; you can migrate your data and cut your annual rebuild time to zero |
| "Is this really for Burning Man?" | Yes — built by a camp lead, every feature matches real camp ops |
| "What happens to our data?" | Isolated per camp, exportable, no lock-in |

**Anti-persona:** Camps that prefer radical decentralization and don't want any central tooling; pure regional burns with very different logistics.

## Switching Dynamics
**Push:** Spreadsheet chaos, data scattered across tools, manual dues tracking, leads burning out
**Pull:** Single source of truth, self-serve for members, built-in camp concepts
**Habit:** "We've always done it this way" / the spreadsheet lives in someone's Google Drive
**Anxiety:** "What if it breaks during crunch time?" / "Will my co-leads actually use it?"

## Customer Language
**How they describe the problem:**
- "Every year we rebuild the same spreadsheets"
- "I'm drowning in emails about who paid"
- "Nobody can find the Google Form"
**How they describe the value:**
- "Finally, one place for everything"
- "Members can just do it themselves"
**Words to use:** playa, theme camp, camp lead, build week, strike, vibe check, playa name, burn
**Words to avoid:** "users", "clients", "customers" (they're members); corporate SaaS jargon
**Glossary:**
| Term | Meaning |
|------|---------|
| Playa | The desert floor at Burning Man |
| Theme camp | A registered camp at Burning Man |
| Build week | Week before the event when camps set up |
| Strike | Teardown after the event |
| Vibe check | Informal compatibility screening in the application process |
| MOOP | Matter Out Of Place — litter/leave no trace metric |

## Brand Voice
**Tone:** Warm, direct, slightly irreverent — like a camp lead who's seen it all
**Style:** Conversational but confident; not corporate
**Personality:** Organized, community-focused, no-BS, built-for-this

## Proof Points
**Metrics:** Managing 50+ person camps since 2019; 1 live camp on the platform
**Customers:** 1 camp (founder's own camp) — thrilled with the product
**Testimonials:** Available — camp members and leads love it (not yet captured in copy)
**Value themes:**
| Theme | Proof |
|-------|-------|
| Saves time | Replaces 10–20 hrs/yr of spreadsheet work |
| Built for real camps | Every feature from real camp ops experience |
| Easy to start | "Launch in minutes, no setup fees, no dev team" |

## Goals
**Business goal:** Grow camp adoption; move from free users to paid Pro/Scale
**Conversion action:** "Create your camp" → /orgs/new
**Current metrics:** 1 camp live; no paying customers yet; billing/payment flow not yet implemented
