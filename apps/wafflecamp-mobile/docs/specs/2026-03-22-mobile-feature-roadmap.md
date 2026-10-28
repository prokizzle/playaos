# Mobile Feature Roadmap — WaffleCamp 2026

**Date:** 2026-03-22
**Event:** Burning Man Aug 30 – Sep 7, 2026 (build week ~Aug 23)
**Deploy strategy:** Expo OTA for JS-only changes, app store build for native dependencies

---

## Feature Inventory

| # | Feature | Target | Native Dep? |
|---|---------|--------|-------------|
| 1 | Profile photo upload | May | No (expo-image-picker bundled) |
| 2 | Important dates screen | May | No |
| 3 | Custom packing items | May | No |
| 4 | Directory filters (shelter, shift) | May | No |
| 5 | Shelter management (full wizard) | June-July | No |
| 6 | Bike rentals | June-July | No |
| 7 | Offline caching (read + queued writes) | June-July | Yes (MMKV, NetInfo) |
| 8 | BRC guide + playa resources | Early Aug | No (after offline foundation) |
| 9 | Dashboard lazy-loading | Ongoing | No |
| 10 | Auto-save application fields | Ongoing | No |
| 11 | Simplify admin mobile | Ongoing | No |
| 12 | GiveButter WebView polish | Ongoing | No |

**Cut:** Rideshare coordination (not needed), Admin check-in (backlogged as WAF-150).

---

## 1. Profile Photo Upload

**Flow:** Profile screen → tap avatar → action sheet (Camera / Photo Library / Remove) → crop to square → upload.

**Implementation:**
- `expo-image-picker` with `allowsEditing: true, aspect: [1, 1]`
- Upload via `api.post('/api/member/profile/photo')` as multipart form data
- On success, invalidate profile query cache
- Show progress indicator during upload
- `WaffleAvatar` already exists — renders new photo URL

**Screens touched:** Profile view (tap avatar), profile edit (tap avatar).

---

## 2. Important Dates Screen

**Flow:** Dashboard "Important Dates" section → "See All" → dedicated screen.

**Implementation:**
- New screen: `app/(member)/important-dates.tsx`
- Reuse `important_dates` Supabase query without `limit(5)`
- Group by month, show date, title, description
- Pull-to-refresh
- "Add to Calendar" per date using `expo-calendar` (same pattern as shift calendar sync)

---

## 3. Custom Packing Items

**Flow:** Packing list → "Add Item" button → text input → save to `member_custom_packing_items`.

**Implementation:**
- Extend `usePacking` hook to fetch `member_custom_packing_items`
- Add insert/delete mutations (direct Supabase)
- Render in a "My Items" section at bottom
- Custom items have delete swipe/button; admin items do not

---

## 4. Directory Filters

**Flow:** Directory search bar → filter chips: "My Shelter", "My Shift", "Attending".

**Implementation:**
- Extend `directoryQueryOptions` with `shelter_id` and `shift_id` params
- "My Shelter": filter by user's shelter via `shelter_assignments`
- "My Shift": dropdown to pick shift, filter by `shift_signups`
- "Attending" filter: already partial, make it a visible `WaffleChip`

---

## 5. Shelter Management

**Screens:**
- `app/(member)/shelter/index.tsx` — shelter home (your shelter or find one)
- `app/(member)/shelter/create.tsx` — create shelter (name, type, capacity)
- `app/(member)/shelter/invite.tsx` — invite members
- `app/(member)/shelter/invitations.tsx` — pending invitations

**Member states:**
1. No shelter → "Create Shelter" + "Browse Invitations"
2. Has shelter → name, type, sheltermates list, invite button, leave button
3. Pending invites → badge, accept/decline actions

**APIs (all exist in admin app):**
- `GET /api/member/shelter`
- `POST /api/member/shelter/invite`
- `POST /api/member/shelter/join`
- `POST /api/member/shelter/leave`
- `POST /api/member/shelter/respond`
- `POST /api/member/shelter/generate-name`

**Push notification:** Add `shelter_invitation` category → deep-link to invitations.

**Navigation:** Section on member dashboard linking to shelter screen.

---

## 6. Bike Rentals

**Screen:** `app/(member)/bikes.tsx` — two states.

**States:**
1. No rental → browse bike types → "Request" button → confirm
2. Has rental → bike type, number, pickup location, return instructions

**APIs:**
- `GET /api/member/bikes`
- `POST /api/member/bikes`

**Navigation:** Link from dashboard and profile.

---

## 7. Offline Caching

**Architecture:**
- `@tanstack/react-query-persist-client` + `createSyncStoragePersister` backed by `react-native-mmkv`
- On launch: hydrate cache from MMKV → show cached data → background refetch
- Queued writes: offline mutations stored in MMKV queue, replayed on reconnect
- Network detection: `@react-native-community/netinfo`

**Cached reads:** Profile, shelter, shifts, packing list, directory, important dates, dashboard.

**Queued writes:** Packing toggles, profile updates, shelter invite responses.

**New native dependencies:** `react-native-mmkv`, `@react-native-community/netinfo` → requires app store build.

**UI indicators:**
- Global offline banner: "You're offline — showing cached data"
- Per-mutation: "Saving when back online..."
- Sync complete toast on reconnect

---

## 8. BRC Guide & Playa Resources

### Data Sources
1. **Camp data** — `/api/member/playa/art`, `/api/member/playa/events` (own DB)
2. **BRC data** — `api.burningman.org` (art, camps, events). Free API key. Data drops ~Aug 4.

### Screens
- `app/(member)/playa/index.tsx` — tabs: Art | Camps | Events | Map
- `app/(member)/playa/art/[id].tsx` — art detail
- `app/(member)/playa/camp/[id].tsx` — camp detail
- `app/(member)/playa/event/[id].tsx` — event detail

### Art Tab
- Search + filter ("Our Camp" vs "All BRC")
- Row: name, artist, thumbnail, clock + street
- Sort by name or distance from camp

### Camps Tab
- Searchable list, your camp pinned at top
- Row: name, location, hometown

### Events Tab
- Grouped by day, filter by type and "Our Camp"
- "Now" indicator for current events
- Sort by time within day

### Map Tab
- Static BRC map image (bundled or downloaded once)
- Pins for art and camps using clock + street coordinates
- Tap pin → bottom sheet with name + "View Details"
- Camp pin highlighted in different color
- Pannable/zoomable image with overlaid pins, no GPS

### Offline
- Full BRC dataset cached to MMKV on first fetch (~Aug 4)
- Map image bundled or cached
- All screens fully functional offline
- Daily background refresh when online

### API Integration
- `lib/burning-man-api.ts` — fetch from `api.burningman.org`
- API key in `EXPO_PUBLIC_BRC_API_KEY`
- Clock position parsing → relative x/y for map overlay
- Fetch full dataset once, cache, refresh daily max

### Navigation
- "Playa Guide" section on member dashboard

---

## 9. Dashboard Lazy-Loading

Each dashboard section becomes independent with its own query, loading skeleton, and inline error with retry. Uses existing `WaffleSkeletonView` and `SectionError` component.

**Files:** `app/(member)/(tabs)/dashboard.tsx`, `hooks/use-dashboard.ts`.

---

## 10. Auto-Save Application Fields

Debounced auto-save (1.5s after last field change) using existing `useSaveDraft`. Subtle "Saving..." / "Saved" indicator in header. Restore from last draft on mount (already works).

**Files:** `app/(applicant)/application/index.tsx`, step components.

---

## 11. Simplify Admin Mobile

**Remove:**
- `app/(admin)/shopping-list.tsx` — procurement is desktop
- `app/(admin)/interviewers.tsx` — full workload view is desktop

**Add:** "My Interviews" section on admin dashboard — interviews assigned to current admin with quick actions.

---

## 12. GiveButter WebView Polish

- Loading skeleton/progress bar while WebView loads
- Error handling with retry (not white screen)
- Detect payment completion → native success state
- "Back to Dashboard" button after success
- Prevent accidental back-swipe during payment (confirm dialog)

**Files:** `components/givebutter-webview.tsx`, `app/(member)/pay-dues.tsx`.

---

## Decisions Log

| Decision | Choice | Rationale |
|----------|--------|-----------|
| Shelter scope | Full wizard (create/join/invite/leave) | Members are both shelter leads and joiners |
| Rideshare | Cut | Not needed per product owner |
| Bike rentals | Browse + request | Low complexity, useful in-field |
| Check-in/check-out | Backlogged (WAF-150) | Nobody asked for it yet |
| Offline strategy | Read cache + queued writes | Packing toggles and profile edits need offline writes |
| BRC guide scope | Full guide with offline | Differentiator — everything in one app |
| Map approach | Static map overlay with pins | 80% of value at 20% of effort; saves battery |
| Payment | Polish WebView, no native payment | GiveButter doesn't charge fees |
| Deploy | OTA for JS, app store for native deps | Only offline caching (MMKV/NetInfo) needs store build |
