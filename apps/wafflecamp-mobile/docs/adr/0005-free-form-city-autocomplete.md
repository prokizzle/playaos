# ADR-0005: City field is free-form Mapbox autocomplete, not MAJOR_METROS-restricted

**Date**: 2026-05-18
**Status**: accepted (supersedes [ADR-0003](0003-mapbox-major-metros.md))
**Deciders**: Nick Prokesch, Claude Code

## Context

[ADR-0003](0003-mapbox-major-metros.md) designed the home-city field to be hard-restricted to a hand-curated `MAJOR_METROS` list (~104 entries). The premise was that proximity matching to known metros via Haversine would keep the directory clustered cleanly. In practice we hit three problems:

1. **Hand-curation does not scale.** Every region we miss is a user blocked by a "No major metros found near that location" empty state. Worldwide coverage of every plausible member city is an unbounded list.
2. **The proposed "curate from production data" workflow doesn't work at our scale.** With a small user base, `profiles.home_city` has too few values to identify the gaps. Asking the team manually doesn't scale either.
3. **Mapbox has no native population or "major city" filter.** Verified against Mapbox v5 Geocoding and v6 Search Box docs — no population field in responses, no `minPopulation` query parameter. Resolving "biggest closest major city" requires a separate cities dataset (Geonames, SimpleMaps, OpenStreetMap with curated population data) and either a backend lookup endpoint or a bundled dataset on device. That's real infrastructure work, justified only when directory clustering becomes a load-bearing feature.

## Decision

The city field accepts any place Mapbox returns. The Mapbox autocomplete provides canonical names (e.g., `"San Francisco, California, United States"`) with consistent capitalization. We store the full `place_name` directly in `profiles.home_city`. No hand-curated allowlist, no Haversine resolution, no proximity-to-metro restriction.

Free-form input is also accepted (user typed but didn't pick) via the existing degraded-mode fallback when Mapbox is unavailable.

## Alternatives Considered

### Alternative 1: Keep MAJOR_METROS, expand to ~150 via production data query
- **Pros**: simple data shape, clean clustering for the metros we cover
- **Cons**: small user base means no signal to curate from; every missing city blocks a user; unbounded global maintenance
- **Why not**: the curation step doesn't work for our scale

### Alternative 2: Geonames `cities15000` lookup via admin backend (Phase 2)
- **Pros**: true "biggest closest major city" globally; small dataset (~5k entries after filtering to pop ≥100k); free CC BY 4.0; no rate limits if bundled into admin Postgres
- **Cons**: requires a new admin endpoint + PostGIS or similar nearest-neighbor index; adds a backend hop per city pick
- **Why not now**: better as a follow-up once directory clustering becomes valuable (e.g., ride-share matching at scale). Until then, free-form is good enough. Re-normalization of phase-1 free-form values to canonical metros is a one-off backfill query — non-breaking.

### Alternative 3: Mapbox Tiling Service custom tileset with Natural Earth populated places + `SCALERANK`
- **Pros**: stays in Mapbox ecosystem
- **Cons**: tiles are designed for rendering, not query; ~2-3 days of MTS recipe + tile-querying work; the data still requires curation
- **Why not**: overkill for a text field

### Alternative 4: Bundle SimpleMaps World Cities Basic CSV on device
- **Pros**: offline-capable, no runtime API cost after install
- **Cons**: ~1-3 MB app size addition; bundled dataset goes stale until next app update; CC BY 4.0 attribution requirement is fine but adds a credits line
- **Why not now**: same logic as Alt 2 — we don't need clustering yet, so this is solving the wrong problem first

## Consequences

### Positive
- Zero ongoing maintenance — Mapbox handles the global city dataset, including new cities, name updates, and i18n
- No empty-state user blocks; UX is "type your city, pick from suggestions, done"
- Significantly less code: `CityAutocompleteField` drops from ~180 to ~80 lines
- `lib/geo/haversine.ts`, `lib/geo/fuzzy-match.ts`, `lib/content/major-metros.ts` all deleted, along with their tests
- `lib/mapbox.ts` and `__mocks__/mapbox.ts` retained — Mapbox is still the autocomplete source

### Negative
- Directory cannot trivially group members by metro — `"Pleasanton, CA, US"` and `"San Francisco, CA, US"` are different strings to a naive `GROUP BY`
- If directory clustering becomes valuable, we'll need the Phase 2 Geonames or SimpleMaps backend lookup (see Alternative 2)

### Risks
- Mapbox `place_name` formatting may shift over time; we store the raw value, so future name renderings will reflect Mapbox's current canonical form for that locality
- Existing `home_city` values from before this PR (free-form user typing pre-Mapbox-restriction) won't be normalized retroactively. **Mitigation:** a one-off backfill script can rewrite known patterns (e.g., `"SF"` → `"San Francisco, California, United States"`) if/when needed. Cost is low and the values are already inconsistent.


## Context Mesh navigation

- [Decision index and current implementation](../../context/decisions/004-application-and-city-input.md)
