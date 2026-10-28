# Changelog

## 1.0.3 (2026-06-21)

### ✨ Features
- **member**: Full-screen directory detail redesign (#255)
- **profile**: Make years attended editable (#254)
- **directory**: Tap avatar to view full-size photo (#253)

### 🐛 Bug Fixes
- **camp**: Pull playa address from `bm_camps` instead of hardcoded string (#301)
- **shelter**: Align shelter types with backend contract (#304)
- **sdk56**: Remove `@react-navigation/elements`, unblock OTA (#305)
- **auth**: Prevent expired JWT errors by setting SecureStore accessibility (#296)
- **auth**: Use `AFTER_FIRST_UNLOCK` for SecureStore (#291)
- **auth**: Prevent network errors when app is backgrounded (#292)
- **ota-update**: Prevent `EXC_BAD_ACCESS` during reload (#293)
- **documents**: Make Resources tab documents openable (#287)
- **home**: Pull Days-to-Burn target from `important_dates`; always target burn week (#288, #259)
- **api**: Refresh session and retry once on 401 (#265)
- **profile**: Read/write years attended via `member_camp_years`; fix stale toggle (#258, #256)
- **profile**: Send `name` not `real_name` for directory display (#252)
- **shelter**: Paginate invite member search (#241)
- **android**: Add `google-services.json` for Firebase/FCM init (#246)

### 🔧 Chore
- Expo SDK 56 upgrade (RN 0.85.3) (#298)
- Bump `@op-engineering/op-sqlite` 15.2.12 → 16.2.2 (#275)
- Bump TypeScript 5.9.3 → 6.0.3 (#274)
- CI: inline shelter `headerLeft` to fix type error (#306); self-hosted Copilot + CodeQL + grouped Dependabot (#266)

## 1.0.2
- Deep links + push notifications (#238)
