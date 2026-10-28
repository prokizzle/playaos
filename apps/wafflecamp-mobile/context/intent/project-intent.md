# Project Intent: Waffles & House Mobile

## What
The mobile companion for Waffles & House helps prospective members apply and helps camp members prepare, coordinate, and participate. It brings camp information, personal readiness, crew information, logistics, contributions, and agreements into one place.

## Why
Camp participation requires many small commitments across organizers and members. A mobile companion makes preparation and communication easier to access before travel and during camp, including when connectivity is unreliable.

## Current State
Applicant and member experiences are implemented. Members have Home, Crew, Plan, and Camp, plus task-specific pages. Admin accounts enter the member experience; a separate in-app admin console is not present.

This adoption documents the local migration branch. City-wide discovery has been retired there, while camp operations remain. Backend migration has resumed and remains incomplete; this is not a claim that the branch is merged, published, or installed on member devices.

Functional checkboxes in feature pages describe implemented code, not a production acceptance certificate. Where a flow needs a server or device, its implementation and real operational verification remain distinct.

## Current Features
- [Feature: Sign-in and account management](feature-authentication-and-account.md)
- [Feature: Camp applications](feature-applications.md)
- [Feature: Member profiles and crew directory](feature-profiles-and-directory.md)
- [Feature: Readiness and member home](feature-readiness-and-home.md)
- [Feature: Camp information and travel planning](feature-camp-information.md)
- [Feature: Camp shifts and planning](feature-shifts-and-calendar.md)
- [Feature: Packing lists](feature-packing.md)
- [Feature: Shelter coordination](feature-shelter.md)
- [Feature: Bike rental requests](feature-bike-rentals.md)
- [Feature: Dues and payments](feature-dues-and-payments.md)
- [Feature: Documents and signatures](feature-documents.md)
- [Feature: Inbox and communication preferences](feature-communications.md)
- [Feature: Offline camp use](feature-offline-use.md)
- [Feature: App navigation and appearance](feature-appearance-and-navigation.md)
- [Feature: Updates and failure recovery](feature-updates-and-recovery.md)

## Related
- [Decision: Mobile stack and project layout](../decisions/001-tech-stack.md)
- [Decision: Runtime authentication and mixed data access](../decisions/002-auth-and-backend-boundaries.md)
- [Decision: Server cache, local state, and offline replay](../decisions/003-state-cache-and-offline.md)
- [Decision: Application wizard and city input](../decisions/004-application-and-city-input.md)
- [Decision: Shared MD3 theme and form components](../decisions/005-theme-and-components.md)
- [Decision: Checkout and document service boundaries](../decisions/006-checkout-and-document-services.md)
- [Decision: Native permissions, notifications, and lifecycle handling](../decisions/007-native-integrations.md)
- [Decision: Verification and Expo release workflow](../decisions/008-verification-and-release.md)
- [Decision: Existing migration boundary and discovery retirement](../decisions/009-migration-and-discovery-retirement.md)

## Status
- **Created:** 2026-10-09 (Phase: Intent)
- **Status:** Active
- **Note:** Documented from existing implementation on the migration branch; not deployment evidence.

## Workspace preservation

Source main 9f1da34 is now maintained with the camp platform. Existing API adapters, guarded offline edits, retired discovery and maintenance website handoff remain intact. Source import does not activate native sign-in, switch deployed backends, publish an update or establish device acceptance.

- [Workspace import](../decisions/016-workspace-import.md)
- [Root camp experience intent](../../../../context/intent/feature-camp-websites.md)
