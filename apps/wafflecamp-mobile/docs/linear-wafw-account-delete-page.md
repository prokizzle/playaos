**Context:** The mobile app (WAF) now has in-app "Delete my account" (App Store Guideline 1.8). It opens this URL so users can complete deletion on the web.

**Required:** Create (or redirect) the page at **https://wafflecamp.com/account/delete** so users can complete account deletion.

**Acceptance:**
- Page is reachable at `https://wafflecamp.com/account/delete` (or redirect from that path).
- User can confirm and complete account deletion (backend removes Supabase auth user + profile/related data as needed).
- After deletion, user is signed out; next app open shows sign-in.
- If auth is required to access the page, consider signed-in redirect or clear messaging for unauthenticated users.

**Related:** Mobile app initiates via `openBrowserAsync(URLS.deleteAccount)` from Settings, Profile, and applicant Status. See `lib/urls.ts` in wafflecamp-mobile.
