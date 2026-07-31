import { notImplementedOnFrozenTrpc } from "../not-implemented";
import { protectedProcedure, router } from "../trpc";

/**
 * Contacts router — Google Contacts sync (frozen tRPC, ADR-054).
 *
 * Sources:
 *   - src/app/(app)/(portal)/admin/contacts/actions.ts
 *   - src/app/(app)/(portal)/admin/contacts-sync/actions.ts
 */
export const contactsRouter = router({
  getSyncPreview: protectedProcedure.query(async () => {
    notImplementedOnFrozenTrpc("Google Contacts sync preview");
  }),

  syncMembersToContacts: protectedProcedure.mutation(async () => {
    notImplementedOnFrozenTrpc("Google Contacts syncMembersToContacts");
  }),

  deleteContactGroup: protectedProcedure.mutation(async () => {
    notImplementedOnFrozenTrpc("Google Contacts deleteContactGroup");
  }),

  syncMembersToGoogleContacts: protectedProcedure.mutation(async () => {
    notImplementedOnFrozenTrpc("Google Contacts syncMembersToGoogleContacts");
  }),

  getContactsSyncPreview: protectedProcedure.query(async () => {
    notImplementedOnFrozenTrpc("Google Contacts getContactsSyncPreview");
  }),
});
