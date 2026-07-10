import { accountRouter } from "./routers/account";
import { applicationsRouter } from "./routers/applications";
import { calendarRouter } from "./routers/calendar";
import { checkinRouter } from "./routers/checkin";
import { contactsRouter } from "./routers/contacts";
import { documentsRouter } from "./routers/documents";
import { emailRouter } from "./routers/email";
import { exportsRouter } from "./routers/exports";
import { integrationsRouter } from "./routers/integrations";
import { kitchenRouter } from "./routers/kitchen";
import { logisticsRouter } from "./routers/logistics";
import { meetingsRouter } from "./routers/meetings";
import { memberFeaturesRouter } from "./routers/member-features";
import { notificationsRouter } from "./routers/notifications";
import { onboardingRouter } from "./routers/onboarding";
import { orgsRouter } from "./routers/orgs";
import { paymentsRouter } from "./routers/payments";
import { profilesRouter } from "./routers/profiles";
import { settingsRouter } from "./routers/settings";
import { sheltersRouter } from "./routers/shelters";
import { shiftsRouter } from "./routers/shifts";
import { vendorsRouter } from "./routers/vendors";
import { router } from "./trpc";

/**
 * Root tRPC router.
 *
 * Merges the domain-specific routers. (The `dues` router was deleted in PLA-683
 * and the `scholarships` router in PLA-937 — both were divergent re-implementations
 * with no consumers anywhere in the repo. Dues management lives in
 * apps/portal/src/app/member/pay-dues/ and apps/portal/src/app/api/member/dues/;
 * scholarships live in apps/portal/src/app/admin/scholarships/ + the Givebutter-synced
 * scholarship-sync service in packages/portal-data.)
 */
export const appRouter = router({
  account: accountRouter,
  applications: applicationsRouter,
  calendar: calendarRouter,
  checkin: checkinRouter,
  contacts: contactsRouter,
  documents: documentsRouter,
  email: emailRouter,
  exports: exportsRouter,
  integrations: integrationsRouter,
  kitchen: kitchenRouter,
  logistics: logisticsRouter,
  meetings: meetingsRouter,
  memberFeatures: memberFeaturesRouter,
  notifications: notificationsRouter,
  onboarding: onboardingRouter,
  orgs: orgsRouter,
  payments: paymentsRouter,
  profiles: profilesRouter,
  settings: settingsRouter,
  shelters: sheltersRouter,
  shifts: shiftsRouter,
  vendors: vendorsRouter,
});

/** Export the router type for use in the api-client package */
export type AppRouter = typeof appRouter;
