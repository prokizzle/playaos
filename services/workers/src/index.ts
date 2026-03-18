// @playa-os/workers — Lambda handlers (triggers + cron jobs)
//
// Each handler is a standalone Lambda function deployed separately.
//
// Cognito triggers:
//   - Pre-signup:           services/workers/src/triggers/pre-signup.ts
//   - Post-confirmation:    services/workers/src/triggers/post-confirmation.ts
//   - Pre-token-generation: services/workers/src/triggers/pre-token-generation.ts
//   - Custom message:       services/workers/src/triggers/custom-message.ts
//
// EventBridge cron jobs:
//   - Stale bookings:       services/workers/src/cron/stale-bookings.ts
//   - Application audit:    services/workers/src/cron/application-audit.ts
//   - Draft cleanup:        services/workers/src/cron/draft-cleanup.ts
//   - Webhook alerts:       services/workers/src/cron/webhook-alerts.ts
//   - Token expiry:         services/workers/src/cron/token-expiry.ts

export {
  applicationAuditHandler,
  draftCleanupHandler,
  staleBookingsHandler,
  tokenExpiryHandler,
  webhookAlertsHandler,
} from "./cron";
export { handler as customMessageHandler } from "./triggers/custom-message";
export { handler as postConfirmationHandler } from "./triggers/post-confirmation";
export { handler as preSignupHandler } from "./triggers/pre-signup";
export { handler as preTokenGenerationHandler } from "./triggers/pre-token-generation";
