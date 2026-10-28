# ADR-0003: City autocomplete via Mapbox, hard-restricted to MAJOR_METROS

**Date**: 2026-05-18
**Status**: superseded by [ADR-0005](0005-free-form-city-autocomplete.md)
**Deciders**: Nick Prokesch, Claude Code

## Context

The applicant wizard captures `profiles.home_city`, used by the member directory and dashboard
for ride-share matching and metro-based filtering. Free-form input fragments the directory
("Pleasanton" vs "San Francisco" vs "SF" vs "San Fran" all referring to the same metro). We need
a city input that validates against a known set of major metros so directory groupings are clean,
but without forcing users to know the canonical metro name.

## Decision

Use **Mapbox Geocoding API** as the autocomplete provider. Client-side, every Mapbox result is
resolved to a curated `MAJOR_METROS` entry (direct name match OR by Haversine within 50 mi). The
dropdown only shows resolved metros; results that don't resolve are discarded. The stored
`home_city` value is **always** the canonical `MAJOR_METROS.name` or empty.

## Alternatives Considered

### Alternative 1: Curated list + fuzzy match only (no API)
- **Pros**: $0 cost, no API key, no network dependency
- **Cons**: no proximity matching — "Pleasanton" never suggests "San Francisco"; only handles
  typos and aliases
- **Why not**: misses the core "suggest nearest metro" UX

### Alternative 2: Curated list + expo-location.geocodeAsync on blur
- **Pros**: $0 cost, uses OS system geocoder, suggests proximity-based corrections
- **Cons**: 200–500ms blur delay; less reliable than a managed Places API; iOS/Android system
  geocoders return inconsistent metadata
- **Why not**: quality of results not high enough for a customer-facing field

### Alternative 3: Google Places Autocomplete
- **Pros**: most globally comprehensive, mature SDK ecosystem
- **Cons**: 4× more expensive after free tier (~$2.83 / 1k sessions vs Mapbox $0.75), Google
  account/billing setup overhead
- **Why not**: Mapbox quality is more than sufficient at significantly lower cost

### Alternative 4: Mapbox with a soft "did you mean?" suggestion banner (allow non-metros)
- **Pros**: user can pick any city, with a gentle nudge to a metro when nearby
- **Cons**: users frequently dismiss banners; directory keeps fragmenting; the camp explicitly
  wants metro-level grouping
- **Why not**: the business need is metro-level grouping, not user choice

## Consequences

### Positive
- Directory groups cleanly — every `home_city` value is one of ~104 canonical metro names (target ~150 before merge)
- Dropdown UX guides users to the right metro via proximity matching ("Pleasanton" shows
  "San Francisco · matched from Pleasanton, CA")
- 4× cheaper than Google Places; free tier (100k req/mo) covers ~10k applications/mo
- No SDK dependency — plain `fetch` to a documented endpoint

### Negative
- Adds a vendor dependency on Mapbox + a public API token to manage
- `MAJOR_METROS` list must be curated and kept current; risk of missing cities for new applicants
- Users in genuinely remote areas (no major metro within 50 mi) see "No major metros nearby" and
  must leave the field blank — acceptable since the field is optional, but a noticeable miss

### Risks
- Mapbox outage degrades the field to free-form input (logged via `lib/logger`). Stored values
  during outage may not be canonical; reconciled on next edit
- API token leak via reverse engineering of the bundled app. Mitigation: token is restricted to
  the iOS bundle ID and Android SHA-1 in Mapbox's dashboard
- `MAJOR_METROS` curation drift — needs periodic review against `profiles.home_city` distribution
