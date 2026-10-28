# App Store Connect — Notes for the Reviewer

**Use the text below in App Store Connect → App Store → [Your Version] → App Review Information → Notes.**

---

## Reviewer instructions (paste below)

**App name:** WaffleCamp (user-facing brand: **Waffles & House**)

**What the app is:**  
WaffleCamp is the official mobile app for **Waffles & House**, a Burning Man theme camp. It is used by:
- **Applicants** — to learn about the camp and submit an application to join
- **Members** — to view their shifts, pay camp dues, access the member directory, packing list, and documents, and manage their profile
- **Admins** — to review applications, manage inventory and tasks, and perform camp operations

**How to test:**

1. **Sign-in (required):**  
   The app requires an account. You can sign in with:
   - **Sign in with Apple** (iOS)
   - **Continue with Google**
   - **Email:** Enter any email and tap “Send Verification Code,” then enter the code from the email (check spam), or use “I have a password” and sign in with email/password if you have an existing account.

2. **Roles:**  
   After sign-in, the app routes by role:
   - **Applicant:** Application status and multi-step application wizard
   - **Member:** Dashboard (shifts, payment status, onboarding), Shifts, Packing, Directory, Profile; Pay Dues (camp dues via external Givebutter checkout)
   - **Admin:** Dashboard, Applications, Inventory, Tasks, Profile (with “Switch to Admin View” for admins who also have member view)

3. **Demo / reviewer account:**  
   If we have provided a demo account in the “Sign-in information” field, use that to access the member or admin experience. Otherwise, use Sign in with Apple or Google to create a new account; you will land in the applicant or apply-info flow. To see member features, an account must be approved as a member in our backend (we can provide a test member account if needed).

4. **Payments:**  
   Camp dues are paid **outside the app** via Givebutter (web checkout). The app does not use In-App Purchase; payments are for real-world camp dues and events, not digital goods.

5. **Privacy & Terms:**  
   Links to our Privacy Policy and Terms of Service appear on the sign-in screen (“By continuing, you agree to…”) and in Profile and Settings (member and admin).

**Technical notes:**
- First launch may show a short animated splash while auth state loads.
- Push notifications are optional (Expo Notifications); permission is requested in context.
- The app uses Supabase for backend and may require network access for all features.

**Support:**  
[Your support email or URL — e.g. support@wafflecamp.com or https://wafflecamp.com/contact]

---

## Optional: Short version (if character limit is tight)

**WaffleCamp** is the app for the Burning Man theme camp **Waffles & House**. It is for applicants (apply to join), members (shifts, dues, directory, profile), and admins (applications, inventory, tasks). Sign-in is required; use **Sign in with Apple**, **Google**, or **Email** (Send Verification Code or password). Camp dues are paid via external Givebutter web checkout (no IAP). Privacy Policy and Terms are linked on sign-in and in Settings/Profile. Demo account provided in sign-in field if applicable.
