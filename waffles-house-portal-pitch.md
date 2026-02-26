# Waffles & House Camp Portal
## A Modern Membership Management System for a 120-Member Burning Man Camp

---

# Executive Summary

Waffles & House is a 120-member, 501(c)(3) nonprofit Burning Man theme camp that currently manages membership, payments, shelter assignments, and shift scheduling across **two disconnected Google Sheets** (14+ tabs each), **Squarespace forms**, and **Zeffy payment processing**—all stitched together with manual copy/paste workflows.

This proposal outlines a custom-built membership portal that consolidates these fragmented systems into a single, purpose-built application. The portal will automate the application-to-member pipeline, eliminate manual data entry, and provide real-time visibility into camp operations—all while maintaining the fee-free payment processing critical to nonprofit budgets.

**Estimated Build Time:** 4–6 weeks with Claude Code assistance  
**Ongoing Cost:** $0–25/month (free tier eligible)  
**Annual Time Savings:** 100+ admin hours

---

# The Problem

## Current State: Death by Spreadsheet

```
┌─────────────┐     ┌─────────────┐     ┌─────────────┐
│ Squarespace │────▶│    Zeffy    │────▶│Google Sheets│
│    Form     │     │  Payments   │     │   (Manual)  │
└─────────────┘     └─────────────┘     └─────────────┘
                           │                   │
                    Manual Export         Manual Entry
                           │                   │
                           ▼                   ▼
                    ┌─────────────────────────────┐
                    │     Master Admin Sheet      │
                    │  • 2025 Camp Roster         │
                    │  • Shelter Assignments      │
                    │  • Shift Scheduling         │
                    │  • Zeffy Data (copy/paste)  │
                    │  • SAPs Tracking            │
                    │  • Headcounts               │
                    │  • 8 more tabs...           │
                    └─────────────────────────────┘
                                 │
                          Manual Sync
                                 │
                                 ▼
                    ┌─────────────────────────────┐
                    │      Camp Ops Sheet         │
                    │  • Interviews New Campers   │
                    │  • Vendor Payments          │
                    │  • Build/Strike Tasks       │
                    │  • Inventory                │
                    │  • 30+ more tabs...         │
                    └─────────────────────────────┘
```

### Pain Points

| Problem | Impact | Current Workaround |
|---------|--------|-------------------|
| **Zeffy has no API** | Payment data must be manually exported and copy/pasted into roster | Admin spends 2+ hours/week on data entry |
| **Interview tracking in separate sheet** | Application status disconnected from payment status | Cross-reference two spreadsheets for every applicant |
| **Shelter assignments via newline-separated text** | "- Avery M. \n- Kai N. \n- Morgan D." in one cell | No way to query "who's in RV #3?" |
| **Shift eligibility not linked to arrival/departure** | Can accidentally assign someone to Monday shift when they arrive Tuesday | Manual calendar cross-checking |
| **Headcounts calculated manually** | "How many vegans on Wednesday?" requires counting cells | Error-prone, time-consuming |
| **No member self-service** | Members can't update their own arrival dates or shift preferences | Email/WhatsApp requests to admins |
| **92 interview records across 13 columns** | Rowan, Ellis, and Sage each have their own notes column | Information silos, no shared view |

### The Real Cost

For a volunteer-run nonprofit, every hour spent on data entry is an hour not spent on:
- Building the camp
- Creating memorable experiences
- Supporting new members
- Actually enjoying Burning Man

---

# The Solution

## A Purpose-Built Membership Portal

```
┌─────────────────────────────────────────────────────────────┐
│                    WAFFLES & HOUSE PORTAL                    │
│                                                              │
│  ┌──────────────┐  ┌──────────────┐  ┌──────────────┐       │
│  │  APPLICANT   │  │    MEMBER    │  │    ADMIN     │       │
│  │    VIEW      │  │     VIEW     │  │     VIEW     │       │
│  │              │  │              │  │              │       │
│  │ • Apply      │  │ • Profile    │  │ • Review     │       │
│  │ • Status     │  │ • Payments   │  │ • Assign     │       │
│  │ • Interview  │  │ • Shifts     │  │ • Track      │       │
│  │ • Schedule   │  │ • Documents  │  │ • Export     │       │
│  └──────────────┘  └──────────────┘  └──────────────┘       │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐ │
│  │                    AUTOMATIONS                          │ │
│  │                                                         │ │
│  │  Givebutter ──webhook──▶ Payment auto-recorded          │ │
│  │  Cal.com ────webhook──▶ Interview auto-scheduled        │ │
│  │  Approval ───trigger──▶ Payment link auto-sent          │ │
│  │  Arrival ────trigger──▶ Shift eligibility auto-updated  │ │
│  │  Daily ──────cron─────▶ Reminder emails auto-sent       │ │
│  │                                                         │ │
│  └────────────────────────────────────────────────────────┘ │
│                                                              │
│  ┌────────────────────────────────────────────────────────┐ │
│  │                  GOOGLE SHEETS EXPORT                   │ │
│  │                                                         │ │
│  │  One-click sync to familiar spreadsheet format          │ │
│  │  Backward compatible with existing workflows            │ │
│  │                                                         │ │
│  └────────────────────────────────────────────────────────┘ │
└─────────────────────────────────────────────────────────────┘
```

---

# Why Build Custom?

## We Evaluated 15+ Off-the-Shelf Solutions

| Platform | Problem |
|----------|---------|
| **Wild Apricot** | No interview workflow—assumes "pay to join" |
| **Neon CRM** | $199/month if using external payments |
| **MemberClicks** | $375+/month, 30-step setup per member |
| **Join It / Memberful** | No approval workflow at all |
| **Monday.com** | Great for tasks, not membership pipelines |
| **Airtable + Zeffy** | Zeffy has no API—still manual sync |

### The Core Issue

Most membership platforms assume a simple flow:

```
Apply → Pay → You're a Member
```

But Burning Man camps need:

```
Apply → Interview → Approve → Pay → Assign Shelter → Assign Shifts → Track Arrival → You're a Member
```

**No off-the-shelf platform supports this without expensive customization.**

## Why Givebutter Over Zeffy?

| Feature | Zeffy | Givebutter |
|---------|-------|------------|
| Transaction fee | 0% | 0% (with optional tips) |
| **API** | ❌ None | ✅ Full REST API |
| **Webhooks** | ❌ Zapier only | ✅ 9 event types |
| Custom fields | ✅ | ✅ |
| Multi-tier pricing | ✅ | ✅ |

**Zeffy's lack of API is the single biggest limitation of your current stack.** Givebutter provides the same fee-free processing with full programmatic access.

---

# How the System Works

## The Member Journey

### 1. Application (Public)

```
Applicant visits → yourcamp.com/apply

┌─────────────────────────────────────────┐
│         WAFFLES & HOUSE APPLICATION      │
│                                          │
│  Name: [_______________]                 │
│  Email: [_______________]                │
│  Phone: [_______________]                │
│  Referred by: [_______________]          │
│                                          │
│  Why do you want to join? [________]     │
│  Burning Man experience: [________]      │
│  Shelter type: [Shiftpod ▼]              │
│  Arrival date: [Aug 24 ▼]                │
│  Departure date: [Sep 1 ▼]               │
│                                          │
│  [Submit Application]                    │
└─────────────────────────────────────────┘

         │
         ▼ Auto-triggers

✉️ Welcome email sent
📋 Application appears in admin queue
```

### 2. Interview Workflow (Admin)

```
Admin visits → yourcamp.com/admin/applications

┌─────────────────────────────────────────────────────────────┐
│  APPLICATIONS                                    [Export]   │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ Filter: [All ▼]  Status: [Needs Interview ▼]        │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌──────────────────────────────────────────────────────┐  │
│  │ Riley Castellano          Referred by: Jordan        │  │
│  │ Status: Intro Email Sent  Virgin: Yes                │  │
│  │ Shelter: Shiftpod         Arrival: Aug 24            │  │
│  │                                                      │  │
│  │ [Assign to Rowan ▼]  [Schedule Interview]  [Notes]   │  │
│  └──────────────────────────────────────────────────────┘  │
│                                                             │
│  ┌──────────────────────────────────────────────────────┐  │
│  │ Chris Doe + Jamie         Referred by: Ellis        │  │
│  │ Status: Interviewed       Virgin: No                 │  │
│  │ Shelter: RV 50 Amp        Arrival: Aug 23            │  │
│  │                                                      │  │
│  │ [✓ Approve]  [✗ Reject]  [View Notes]                │  │
│  └──────────────────────────────────────────────────────┘  │
└─────────────────────────────────────────────────────────────┘
```

**Clicking "Schedule Interview"** → Opens Cal.com booking for that admin  
**Clicking "Approve"** → Auto-sends Givebutter payment link via email

### 3. Payment (Automated)

```
Applicant receives email:

┌─────────────────────────────────────────┐
│  🎉 You've been accepted to             │
│     Waffles & House 2025!               │
│                                         │
│  Your membership tier: RV 50 Amp        │
│  Amount due: $1,800                     │
│                                         │
│  [Complete Payment →]                   │
│                                         │
│  (Links to Givebutter checkout)         │
└─────────────────────────────────────────┘

         │
         ▼ Givebutter webhook fires

┌─────────────────────────────────────────┐
│  Portal automatically:                  │
│  • Records payment amount               │
│  • Updates member status to "Paid"      │
│  • Sends confirmation email             │
│  • Unlocks member dashboard access      │
└─────────────────────────────────────────┘
```

### 4. Member Dashboard (Self-Service)

```
Member visits → yourcamp.com/dashboard

┌─────────────────────────────────────────────────────────────┐
│  👋 Welcome back, Chris!                                    │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ MEMBERSHIP STATUS                                    │   │
│  │                                                      │   │
│  │ Status: ✅ Paid                                      │   │
│  │ Tier: RV 50 Amp ($1,800)                            │   │
│  │ Shelter: RV #2 with Jamie Rivera                       │   │
│  │ Arrival: Saturday Aug 23 (Build)                    │   │
│  │ Departure: Friday Aug 29                            │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ MY SHIFTS                                            │   │
│  │                                                      │   │
│  │ 🧇 Waffle/Bar: Thursday 8pm-11pm                     │   │
│  │ 🍳 Cook: Sunday (COOKING CREW)                       │   │
│  │ 🧹 Clean: None assigned                              │   │
│  │                                                      │   │
│  │ [Sign Up for Available Shifts]                       │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ PROFILE                           [Edit]             │   │
│  │                                                      │   │
│  │ Emergency Contact: Jamie Rivera, (702) 555-0134      │   │
│  │ Dietary: None                                        │   │
│  │ T-Shirt: Men's L                                     │   │
│  │ Epipen Required: No                                  │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ DOCUMENTS                                            │   │
│  │                                                      │   │
│  │ ☐ Camp Waiver (required)           [Sign]           │   │
│  │ ✅ Code of Conduct (signed 6/15)                     │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

### 5. Admin Operations

```
Admin visits → yourcamp.com/admin/shelters

┌─────────────────────────────────────────────────────────────┐
│  SHELTER ASSIGNMENTS                         [Add Shelter]  │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ RV #1 (30 Amp) - 31ft                    Lead: Remy │   │
│  │ ├── Remy (arriving Sat)                              │   │
│  │ ├── Member 2                                         │   │
│  │ ├── Member 3                                         │   │
│  │ └── Member 4                              [4/4 full] │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ RV #2 (50 Amp) - 45ft            Lead: Chris Doe     │   │
│  │ ├── Chris Doe (arriving Sat build)                   │   │
│  │ └── Jamie Rivera                          [2/3 slots]│   │
│  │                                                      │   │
│  │ [+ Drag members here to assign]                      │   │
│  └─────────────────────────────────────────────────────┘   │
│                                                             │
│  UNASSIGNED MEMBERS (12)                                   │
│  ┌─────────────────────────────────────────────────────┐   │
│  │ [Riley Castellano] [Casey L.] [Harper Q.] ...        │   │
│  └─────────────────────────────────────────────────────┘   │
└─────────────────────────────────────────────────────────────┘
```

---

# Automations

## What Happens Automatically

| Trigger | Automation | Current State |
|---------|------------|---------------|
| **Application submitted** | Welcome email sent, appears in admin queue | Manual email |
| **Interview scheduled** | Cal.com booking syncs to portal, status updates | Manual tracking |
| **Application approved** | Givebutter payment link emailed to applicant | Manual email with link |
| **Payment received** | Webhook updates status, confirmation email sent, dashboard unlocked | Manual CSV export + copy/paste |
| **Arrival date changed** | Shift eligibility automatically recalculated | Manual cross-reference |
| **Daily at 9am** | Reminder emails for unpaid approved applicants | Manual follow-up |
| **Weekly** | Google Sheets export auto-updated | Manual export |

## Automated Calculations

| Question | Current | With Portal |
|----------|---------|-------------|
| "How many vegans on Wednesday?" | Count cells manually | `SELECT COUNT(*) WHERE 'vegan' = ANY(dietary) AND arrival <= 'Aug 27' AND departure >= 'Aug 27'` → **Instant** |
| "Who can work Monday shift?" | Cross-reference arrival dates | Automatic filter: only shows members present on Monday |
| "What's RV #3's headcount?" | Parse newline-separated cell | Relational query → **3 members** |
| "Who hasn't paid yet?" | Compare two sheets | Status filter → **15 applicants** |
| "Total collected vs. expected?" | Calculator + manual sum | Dashboard widget → **$89,550 / $119,400** |

---

# Features

## MVP (Month 1)

### For Applicants
- ✅ Online application form
- ✅ Application status tracking
- ✅ Interview scheduling via Cal.com
- ✅ Automated approval/rejection emails
- ✅ Secure payment via Givebutter

### For Members
- ✅ Personal dashboard
- ✅ Profile management (dietary, emergency contact, arrival/departure)
- ✅ Shift signup calendar
- ✅ Shelter assignment visibility
- ✅ Document viewing

### For Admins
- ✅ Application review queue with filtering
- ✅ Interview assignment to specific admins
- ✅ Multi-interviewer notes (Rowan, Ellis, Sage pattern)
- ✅ One-click approve/reject with auto-emails
- ✅ Real-time payment status (no more CSV exports)
- ✅ Shelter assignment drag-and-drop
- ✅ Shift calendar with coverage visibility
- ✅ Member search and filtering
- ✅ One-click Google Sheets export

### Automated
- ✅ Givebutter payment webhooks
- ✅ Cal.com interview scheduling webhooks
- ✅ Email notifications (welcome, approval, payment confirmation, reminders)
- ✅ Shift eligibility based on arrival/departure dates
- ✅ Daily headcount calculations

## Phase 2 (Month 2-3)

- 🔄 Round-robin interview assignment
- 🔄 Visual shelter placement map (drag shelters on camp layout)
- 🔄 Automated shift scheduling suggestions
- 🔄 Bulk email campaigns
- 🔄 Document upload + e-signature (waivers)
- 🔄 Ticket/SAP tracking
- 🔄 Budget and vendor payment tracking
- 🔄 Inventory management
- 🔄 Build/Strike task assignment

---

# Problems Solved

| Problem | Before | After |
|---------|--------|-------|
| **Manual payment data entry** | 2+ hours/week copying from Zeffy | Zero—webhooks sync instantly |
| **Disconnected interview tracking** | Separate Ops sheet, cross-reference constantly | Single source of truth |
| **"Is this person paid?"** | Check two spreadsheets | Glance at status badge |
| **Shelter assignments as text blobs** | "- Name1 \n- Name2" in cells | Proper relational data, queryable |
| **Shift scheduling blind spots** | Assign someone not on playa | System prevents invalid assignments |
| **Member profile updates** | Email admins, wait for manual update | Self-service dashboard |
| **Headcount calculations** | Manual counting, error-prone | Real-time computed views |
| **"Who referred this person?"** | Search through interview notes | Dedicated field, filterable |
| **Multi-admin interview notes** | Separate columns per person | Unified notes with attribution |
| **New admin onboarding** | "Here's 14 spreadsheet tabs, good luck" | Role-based UI, guided workflows |

---

# Technology Stack

## Core Application

| Layer | Technology | Why |
|-------|------------|-----|
| **Frontend** | Next.js 14 (App Router) | React-based, server components, excellent DX |
| **UI Components** | shadcn/ui + Tailwind CSS | Production-ready components, highly customizable |
| **Backend** | Next.js API Routes + Supabase | Serverless, scales to zero, no server management |
| **Database** | Supabase (PostgreSQL) | Full Postgres power, real-time subscriptions, Row Level Security |
| **Auth** | Supabase Auth | Magic links, email/password, role-based access |
| **File Storage** | Supabase Storage | Documents, waivers, camp photos |
| **Hosting** | Vercel | Free tier, automatic deployments, edge functions |

## Integrations

| Service | Purpose | Cost |
|---------|---------|------|
| **Givebutter** | Payment processing | 0% fees (nonprofit) |
| **Cal.com** | Interview scheduling | Free (self-hosted or free tier) |
| **Resend** | Transactional email | Free up to 3,000/month |
| **Google Sheets API** | Export for backward compatibility | Free |

## Why This Stack?

### Cost: $0-25/month

| Service | Free Tier Limits | Your Usage |
|---------|-----------------|------------|
| Vercel | 100GB bandwidth, 1M function calls | ~5GB, ~50K calls |
| Supabase | 500MB database, 1GB storage, 50K auth users | ~50MB, ~100MB, 150 users |
| Resend | 3,000 emails/month | ~500-1,000 emails/month |
| Givebutter | Unlimited | — |
| Cal.com | Unlimited (self-hosted) | — |

**You'll likely stay on free tiers entirely.** If you exceed limits, Supabase Pro is $25/month.

### Developer Experience

- **Claude Code compatible**: The entire stack is well-documented and Claude can assist with implementation
- **Type-safe**: TypeScript throughout, catches errors before runtime
- **Modern tooling**: Hot reload, automatic deployments, preview URLs for every PR

### Security

- **Row Level Security (RLS)**: Database-level access control—members can only see their own data
- **Magic links**: No passwords to manage or leak
- **HTTPS everywhere**: Vercel handles SSL automatically
- **Webhook signature verification**: Givebutter and Cal.com payloads validated

---

# Data Model

## Core Tables

```
┌─────────────────┐       ┌─────────────────┐
│     members     │       │   applications  │
├─────────────────┤       ├─────────────────┤
│ id              │──┐    │ id              │
│ user_id (auth)  │  │    │ member_id       │──┐
│ name            │  │    │ status          │  │
│ email           │  │    │ interviewer_id  │  │
│ phone           │  │    │ interview_notes │  │
│ shelter_type    │  │    │ referred_by     │  │
│ arrival_date    │  │    │ year            │  │
│ departure_date  │  │    └─────────────────┘  │
│ dietary[]       │  │                         │
│ membership_tier │  │    ┌─────────────────┐  │
│ payment_status  │  │    │    payments     │  │
│ role            │  │    ├─────────────────┤  │
└─────────────────┘  │    │ id              │  │
         │           │    │ member_id       │──┘
         │           │    │ amount          │
         ▼           │    │ givebutter_id   │
┌─────────────────┐  │    │ status          │
│    shelters     │  │    └─────────────────┘
├─────────────────┤  │
│ id              │  │    ┌─────────────────┐
│ shelter_number  │  │    │     shifts      │
│ shelter_type    │  │    ├─────────────────┤
│ lead_member_id  │◀─┘    │ id              │
│ max_occupants   │       │ shift_type_id   │
└─────────────────┘       │ shift_date      │
         │                │ max_slots       │
         ▼                └─────────────────┘
┌─────────────────┐                │
│shelter_assignments│              ▼
├─────────────────┤       ┌─────────────────┐
│ shelter_id      │       │shift_assignments│
│ member_id       │       ├─────────────────┤
│ is_lead         │       │ shift_id        │
└─────────────────┘       │ member_id       │
                          │ status          │
                          └─────────────────┘
```

## Key Design Decisions

1. **Shelter assignments as join table**: Enables "who's in RV #3?" queries
2. **Dietary restrictions as array**: `['vegan', 'gluten_free']` enables flexible filtering
3. **Interviewer notes as JSONB**: `[{interviewer: "Rowan", note: "..."}]` supports multi-admin workflows
4. **Arrival/departure as dates**: Enables shift eligibility calculations
5. **Payment webhook data stored raw**: Full Givebutter payload preserved for debugging

---

# Implementation Timeline

## Week 1: Foundation
- [ ] Project scaffolding (Next.js + Supabase + shadcn)
- [ ] Database schema creation
- [ ] Supabase Auth with magic links
- [ ] Basic member CRUD
- [ ] Admin member list view

## Week 2: Application Pipeline
- [ ] Public application form
- [ ] Admin application queue
- [ ] Interview assignment UI
- [ ] Cal.com integration
- [ ] Approve/reject workflow
- [ ] Email notifications (Resend)

## Week 3: Payments & Shelters
- [ ] Givebutter webhook endpoint
- [ ] Payment status sync
- [ ] Member dashboard
- [ ] Shelter CRUD
- [ ] Shelter assignment UI

## Week 4: Shifts & Polish
- [ ] Shift calendar view
- [ ] Member shift signup
- [ ] Admin shift assignment
- [ ] Google Sheets export
- [ ] Daily reminder cron
- [ ] Testing and bug fixes

---

# Benefits Summary

## For Camp Leadership

| Benefit | Impact |
|---------|--------|
| **100+ hours saved annually** | No more manual data entry from Zeffy |
| **Single source of truth** | No more cross-referencing spreadsheets |
| **Real-time visibility** | Know payment status, headcounts, coverage instantly |
| **Reduced errors** | System prevents invalid shift assignments |
| **Easier onboarding** | New admins get role-based UI, not 14 spreadsheet tabs |

## For Members

| Benefit | Impact |
|---------|--------|
| **Self-service** | Update profile without emailing admins |
| **Transparency** | See application status, shift assignments, shelter info |
| **Mobile-friendly** | Check dashboard from phone on playa |
| **Faster onboarding** | Streamlined application → payment → membership flow |

## For the Camp

| Benefit | Impact |
|---------|--------|
| **Better data quality** | Structured fields vs. free-text cells |
| **Historical records** | Year-over-year membership data in queryable database |
| **Scalability** | System handles 120 members as easily as 200 |
| **Professional image** | Custom portal vs. "fill out this Google Form" |

---

# Risk Mitigation

| Risk | Mitigation |
|------|------------|
| **Givebutter changes pricing** | Webhook architecture works with any payment provider; can swap to Stripe if needed |
| **Build takes longer than expected** | MVP scope is tightly defined; Phase 2 features can remain in spreadsheets |
| **Admins resist change** | Google Sheets export maintains familiar workflow; portal is additive, not replacement |
| **System goes down during Burning Man** | No on-playa dependency; all critical data exportable to offline spreadsheet |
| **Developer leaves project** | Standard tech stack (Next.js/Supabase) has massive community; any React developer can maintain |

---

# Next Steps

1. **Approve scope** — Confirm MVP feature set meets camp needs
2. **Set up accounts** — Givebutter, Supabase, Vercel, Resend, Cal.com
3. **Begin development** — Week 1 foundation with Claude Code assistance
4. **Parallel Givebutter migration** — Set up new payment forms, test webhooks
5. **Beta testing** — Camp council tests with real data
6. **Launch** — Go live before 2026 application season opens

---

# Appendix: Current Spreadsheet Mapping

## Master Admin Sheet → Portal

| Sheet Tab | Portal Destination |
|-----------|-------------------|
| 2025 Camp Roster | `members` table |
| Shelter | `shelters` + `shelter_assignments` |
| Zeffy Data | `payments` (via Givebutter webhook) |
| Shifts by date | `shifts` + `shift_assignments` |
| SAPs | `members.arrival_date` + `members.is_early_build` |
| HEADCOUNTS Dietary & Shirts | Computed views on `members` |
| Ticket Survey Responses | `applications` table |

## Camp Ops Sheet → Portal (Phase 2)

| Sheet Tab | Portal Destination |
|-----------|-------------------|
| Interviews New Campers | `applications` table (MVP) |
| Vendor Payments | `vendors` + `vendor_contracts` (Phase 2) |
| 2025 Chilly Inventory | `inventory_items` (Phase 2) |
| Build / Strike | `tasks` + `task_assignments` (Phase 2) |
| To Do List | `tasks` (Phase 2) |

---

*Document prepared for Waffles & House Camp Council*  
*Last updated: January 2025*
