# Project Intent: Waffles & House Admin

## What
Web application (Next.js App Router) that runs operations for the **Waffles & House** Burning Man theme camp: the full member lifecycle (apply → vet → member → attend), camp dues, Burning Man ticket tracking, and logistics (shelter/RV, shifts, meals/headcount, travel). It also exposes a REST API for the Expo mobile app and an MCP server, and acts as the Camp List OAuth provider.

## Why
Running a large camp is operationally heavy. This app centralizes the member lifecycle, payments (Givebutter dues), member communications (Resend / AWS SES), and physical/logistics planning — replacing spreadsheets and manual coordination — while giving members self-serve access on web and mobile.

## Acceptance Criteria
- Members can recrop their retained original photo through their own authenticated access; missing originals remain unavailable, and avatar-only recrops preserve the original.
- Members retain the assigned-only web schedule, coworker display and history; today's assignments stay in the current camp-local date group. Shared presentation does not activate a separate signup surface.
- Members can clear or update their own profile and communication preferences
  without losing drafts on errors or resubmitting saved changes during retries.
- The member dashboard retains camp appearance and preparation actions while
  sharing its profile, readiness and upcoming-commitment presentation with other camps.
- Applicants can apply and be vetted; members can pay dues, RSVP, and manage shelter/shifts/travel.
- Members see when vendor bike rentals are disabled for the camp, without booking controls or a misleading outage message. Permission and vendor failures stay visible.
- Admins can vet/manage members and export bookkeeping data to Google Sheets (SheetDB).
- Authentication works across web, mobile (Bearer token), and Camp List OAuth, scoped by RLS.
- Transactional and bulk email deliver reliably (Resend + AWS SES pipeline).
- Marketing pages are editable via Sanity CMS.

- Members can save personal attendance history without losing past travel or ticket records.

- Failed shift information reads are reported rather than showing incomplete signup or eligibility information.

## Scope
- [Member-self original photo recropping](../../../../docs/decisions/125-member-self-original-photo-recropping.md)
- [Shared camp dashboard boundary](../../../../docs/decisions/122-shared-camp-portal-components.md)
- [Camp communications](feature-camp-communications.md)
- [Auth & Access](feature-auth-access.md)
- [Applications & Vetting](feature-applications-vetting.md)
- [Dues & Payments](feature-dues-payments.md)
- [BM Ticket Tracking](feature-bm-ticket-tracking.md)
- [Shelter/RV Assignments](feature-shelter-assignments.md)
- [Bookkeeping Sheets Export](feature-bookkeeping-sheets-export.md)

- [Decision: Mobile attendance history](../decisions/009-mobile-attendance-history.md)

## Status
- **Created**: 2026-06-26 (Phase: Intent)
- **Status**: Draft

- [Feature: Admin dashboard](feature-admin-dashboard.md)
