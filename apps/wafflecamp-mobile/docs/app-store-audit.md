# App Store Review Guidelines — Audit

**App:** WaffleCamp (Waffles & House)  
**Bundle ID:** `com.feelingmindful.wafflecamp`  
**Audit date:** 2026-02-22  
**Guidelines source:** [Apple App Store Review Guidelines](https://developer.apple.com/app-store/review/guidelines/)

---

## Summary

| Area | Status | Notes |
|------|--------|--------|
| **1.8 Account Deletion** | ❌ **Gap** | No in-app account deletion; required for apps with account creation. |
| **4.8 Login / Sign in with Apple** | ✅ Compliant | Apple Sign In offered on iOS when Google is available. |
| **5.1 / 5.1.1 Privacy** | ✅ Compliant | Privacy Policy & Terms linked on sign-in and in Settings/Profile. |
| **3.1 Payments** | ✅ Compliant | Dues paid via external Givebutter (physical/camp services); no IAP. |
| **2.1 App Completeness** | ✅ | Full flows for auth, member, applicant, admin. |
| **1.5 Developer / Support** | ⚠️ Verify | Ensure support contact in App Store listing and/or app. |
| **2.3 / 2.3.8 Metadata & Age Rating** | ⚠️ Verify | Ensure description and age rating match app (no objectionable content). |

---

## 1. Safety

### 1.8 Account Deletion — ❌ Action required

**Guideline:** Apps that support account creation must let users **initiate deletion of their account within the app** (from [Apple’s account deletion guidance](https://developer.apple.com/support/offering-account-deletion-in-your-app/)).

**Current state:**
- App has **Sign Out** only (member Profile, Settings, applicant flow).
- No “Delete my account” or equivalent in-app flow.
- Backend has `apple-auth-webhook` for Apple account-delete/revoke; no user-facing deletion.

**Required:**
- Add an **Account** or **Settings** option: “Delete my account” (or equivalent).
- Initiate full account (and associated data) deletion from within the app.
- If deletion is completed on a website, provide a direct link to that page; do not require email/phone support for standard deletion.
- Re-authentication or confirmation steps are allowed; making deletion unnecessarily difficult is not.

**Suggested placement:** Settings screen (member) and equivalent for applicant; consider Profile for consistency.

---

### 1.5 Developer Information — ⚠️ Verify

- Ensure the App Store listing includes a **Support URL** (and optionally Privacy Policy URL).
- If the app displays support/contact info (e.g. in Settings or Profile), ensure it matches the listing.

### 1.6 Data Security

- Auth via Supabase; credentials and tokens handled by Supabase and Expo Secure Store.
- No obvious storage of passwords in plain text; Sign in with Apple / Google / OTP used appropriately.

---

## 2. Performance

### 2.1 App Completeness — ✅

- Auth (Apple, Google, email OTP, password), apply-info, applicant wizard, member dashboard (shifts, payments, profile, directory, packing, documents, pay dues), admin (dashboard, applications, inventory, tasks, etc.) are implemented and functional.

### 2.2 Beta / Demos

- Use TestFlight for beta; no demo-only builds submitted as production.

### 2.3 / 2.3.8 Metadata & Age Rating — ⚠️ Verify

- **Screenshots and description** must match the actual app (Waffles & House / theme camp).
- **Age rating** should reflect content (no objectionable content; likely 4+ or 12+ depending on questionnaire answers).

---

## 3. Business

### 3.1 Payments — ✅ Compliant

- **In-app:** No digital goods or subscriptions sold in the app.
- **Dues:** Camp dues are paid via **Givebutter** (WebView / external browser). This is payment for **physical/camp services and events outside the app**, which is allowed outside of In-App Purchase.
- No StoreKit / IAP used; no guideline violation.

---

## 4. Design

### 4.8 Login (Sign in with Apple) — ✅ Compliant

- **Guideline:** If the app offers third-party login (e.g. Google), it must also offer **Sign in with Apple** on Apple platforms.
- **Current:** Sign-in screen shows “Continue with Apple” (iOS) and “Continue with Google”; email OTP and password are also offered. Apple is present and equivalent.

---

## 5. Legal

### 5.1 / 5.1.1 Privacy & Data Collection — ✅ Compliant

- **Privacy Policy:** Linked on sign-in (“By continuing, you agree to our Terms of Service and Privacy Policy”) and in member Profile and Settings (`https://wafflecamp.com/privacy`).
- **Terms of Service:** Linked in the same places (`https://wafflecamp.com/terms`).
- Users can open these before creating an account and from within the app.

Ensure the **App Store listing** Privacy Policy URL is set and matches the in-app link.

### 5.1.5 Location

- No location-specific logic noted in this audit; if the app later uses location, disclosure and relevance will be required.

---

## Additional implementation notes (for development)

- **Givebutter WebView:** Uses `originWhitelist={['https://*']}`. Consider restricting to the known Givebutter/admin origins if possible, for security and review clarity.
- **Encryption:** `ITSAppUsesNonExemptEncryption: false` is set in `app.json`; ensure this remains accurate for export compliance.

---

## Checklist before submission

1. **Implement in-app account deletion** (Guideline 1.8) and test the flow.
2. Confirm **Support URL** and **Privacy Policy URL** in App Store Connect.
3. Confirm **screenshots, description, and age rating** match the app.
4. (Optional) Tighten Givebutter WebView `originWhitelist` to specific domains.
