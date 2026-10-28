# Maestro E2E Tests

Run with the app already running on a simulator (e.g. `npm run ios`), then:

```bash
npm run e2e                # All flows
npm run e2e:auth           # Auth sign-in → OTP (no session required)
npm run e2e:apply-info     # apply-info → Apply Now → apply-requirements → sign-in (run after sign-out for apply-info)
npm run e2e:sign-out       # Profile → Sign Out → land on apply-info (requires session)
npm run e2e:member        # Member Shifts tab (requires member session)
npm run e2e:member-dashboard  # Member dashboard + Edit Profile (requires member session)
npm run e2e:member-shell-tabs # Deep links + tab testIDs on member shell (requires member session)
npm run e2e:applicant     # Applicant status + wizard steps 0–1 (requires applicant session)
npm run e2e:applicant-full # Applicant wizard all 5 steps + Submit (requires applicant; submits real application)
npm run e2e:admin         # Admin Applications tab (requires admin session)
npm run e2e:admin-detail  # Admin Applications → first row → Application Detail (requires admin + ≥1 application)
```

- **auth-sign-in**: No session required. Signs out if needed, opens sign-in, email OTP path; OTP screen optional.
- **apply-info-requirements**: Best run after sign-out so we land on apply-info; then Apply Now → Before You Apply → Continue to Application → sign-in.
- **sign-out**: Requires any session; Profile → Sign Out → confirm → apply-info.
- **member-shifts**, **member-dashboard**, **applicant-wizard**, **applicant-wizard-full**, **admin-review**, **admin-application-detail**: Sign in automatically via the "I have a password" toggle on the sign-in screen using test users below. Create the test users once so all flows pass.

Install Maestro CLI: <https://get.maestro.mobile.dev>

---

## Test users (for role flows)

The sign-in screen defaults to OTP (verification code). Tap **"I have a password"** to reveal the password field. E2E flows use this to sign in as member, applicant, or admin.

Create these users in Supabase (Auth → Users → Add user, or sign up then set role):

| Email | Password | Role |
|-------|----------|------|
| `member@test.wafflecamp.com` | `TestPassword123!` | member (set in `profiles.role` or JWT `app_metadata.role`) |
| `applicant@test.wafflecamp.com` | `TestPassword123!` | applicant |
| `admin@test.wafflecamp.com` | `TestPassword123!` | admin |

**Role:** Your app likely resolves role from `profiles.role` or from the JWT `app_metadata.role`. After creating each user, ensure they have a row in `profiles` with the correct `role`, or set `app_metadata.role` in Supabase Auth (e.g. via a trigger or dashboard).

**Different password:** If you use another password, set it when running Maestro, e.g. `E2E_PASSWORD=YourPassword maestro test maestro/member-shifts.yaml`, and use `${E2E_PASSWORD}` in the flows (you’d need to add that variable to the YAML).

---

## E2E coverage gaps (remaining)

### Auth
- **OTP completion**: No flow that enters a code and finishes sign-in (would need test/mock OTP).
- **Social sign-in**: Google / Apple paths not exercised.

### Member
- **Directory**: Member list and member detail (`member/[id]`) — not covered.
- **Packing**: Packing list tab — not covered.
- **Settings**, **Pay dues**, **Payments**, **Documents**, **Onboarding** — not covered.

### Applicant
- **Status variants**: "Application Under Review", "Interview Scheduled", "Approved", etc. — only wizard and submit covered.

### Admin
- **Dashboard**: Stats, alerts, tasks — not covered.
- **Inventory**, **Tasks** tabs — not covered.
- **Profile**, **Shopping list**, **Inventory item**, **Inventory audit**, **Interviewers**, **Alerts** — not covered.

### Cross-cutting
- **Admin ↔ Member switch**: Admin "Member View" / "Switch to Admin view" not exercised.
- **Error / offline**: No flows for error states or retry.
- **Push notification deep links**: Not covered.

### Member shell automation

- **Constants**: `constants/member-shell-automation.ts` — `MEMBER_TAB_TEST_IDS`, `MEMBER_SCENE_TEST_IDS`, `memberShellDeepLink(tab)`, `memberShellHref(tab)` (Expo Router), `normalizeMemberShellTabQuery`.
- **Deep links** (custom scheme from `app.json`): `wafflecamp:///(member)?tab=home|directory|plan|camp|burn` (aliases: `crew` → directory, `calendar` → plan). Used in Maestro via `openLink` and wired in-app via `expo-linking` + existing `tab` search param on `/(member)`.
- **Maestro**: `member-shell-tabs.yaml` exercises `openLink` and `tapOn` by `id`.
