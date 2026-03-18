import { accountRouter } from "./routers/account.js";
import { applicationsRouter } from "./routers/applications.js";
import { calendarRouter } from "./routers/calendar.js";
import { caravansRouter } from "./routers/caravans.js";
import { chatRouter } from "./routers/chat.js";
import { checkinRouter } from "./routers/checkin.js";
import { contactsRouter } from "./routers/contacts.js";
import { documentsRouter } from "./routers/documents.js";
import { duesRouter } from "./routers/dues.js";
import { emailRouter } from "./routers/email.js";
import { exportsRouter } from "./routers/exports.js";
import { integrationsRouter } from "./routers/integrations.js";
import { kitchenRouter } from "./routers/kitchen.js";
import { logisticsRouter } from "./routers/logistics.js";
import { meetingsRouter } from "./routers/meetings.js";
import { memberFeaturesRouter } from "./routers/member-features.js";
import { notificationsRouter } from "./routers/notifications.js";
import { onboardingRouter } from "./routers/onboarding.js";
import { orgsRouter } from "./routers/orgs.js";
import { paymentsRouter } from "./routers/payments.js";
import { profilesRouter } from "./routers/profiles.js";
import { scholarshipsRouter } from "./routers/scholarships.js";
import { settingsRouter } from "./routers/settings.js";
import { sheltersRouter } from "./routers/shelters.js";
import { shiftsRouter } from "./routers/shifts.js";
import { vendorsRouter } from "./routers/vendors.js";
import { router } from "./trpc.js";

/**
 * Root tRPC router.
 *
 * Merges all 26 domain-specific routers.
 */
export const appRouter = router({
  account: accountRouter,
  applications: applicationsRouter,
  calendar: calendarRouter,
  caravans: caravansRouter,
  chat: chatRouter,
  checkin: checkinRouter,
  contacts: contactsRouter,
  documents: documentsRouter,
  dues: duesRouter,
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
  scholarships: scholarshipsRouter,
  settings: settingsRouter,
  shelters: sheltersRouter,
  shifts: shiftsRouter,
  vendors: vendorsRouter,
});

/** Export the router type for use in the api-client package */
export type AppRouter = typeof appRouter;
