import { accountRouter } from "./routers/account";
import { applicationsRouter } from "./routers/applications";
import { checkinRouter } from "./routers/checkin";
import { documentsRouter } from "./routers/documents";
import { emailRouter } from "./routers/email";
import { exportsRouter } from "./routers/exports";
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
 * Root tRPC router (frozen — ADR-054). No new procedures.
 *
 * Deleted as consumerless / stub-only:
 * - `dues` (PLA-683), `scholarships` (PLA-937)
 * - `contacts`, `calendar`, `integrations` (PLA-1004) — every procedure was
 *   NOT_IMPLEMENTED Google/Documenso placeholders; no `@trpc/client` in apps/packages
 *
 * Remaining routers stay mounted until each is proven unused and removed the same way.
 */
export const appRouter = router({
  account: accountRouter,
  applications: applicationsRouter,
  checkin: checkinRouter,
  documents: documentsRouter,
  email: emailRouter,
  exports: exportsRouter,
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
