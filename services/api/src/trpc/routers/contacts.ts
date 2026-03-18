import { TRPCError } from "@trpc/server";

import { protectedProcedure, router } from "../trpc.js";

/**
 * Contacts router — Google Contacts sync management.
 *
 * Sources:
 *   - src/app/(app)/(portal)/admin/contacts/actions.ts
 *   - src/app/(app)/(portal)/admin/contacts-sync/actions.ts
 */

export const contactsRouter = router({
  // ── contacts-sync (src/app/(app)/(portal)/admin/contacts-sync/actions.ts) ──

  /** Port from admin/contacts-sync/actions.ts — getSyncPreview */
  getSyncPreview: protectedProcedure.query(async () => {
    // TODO: Requires Google Contacts integration
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message: "Requires Google Contacts integration",
    });
  }),

  /** Port from admin/contacts-sync/actions.ts — syncMembersToContacts */
  syncMembersToContacts: protectedProcedure.mutation(async () => {
    // TODO: Requires Google Contacts integration
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message: "Requires Google Contacts integration",
    });
  }),

  /** Port from admin/contacts-sync/actions.ts — deleteContactGroup */
  deleteContactGroup: protectedProcedure.mutation(async () => {
    // TODO: Requires Google Contacts integration
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message: "Requires Google Contacts integration",
    });
  }),

  // ── contacts (src/app/(app)/(portal)/admin/contacts/actions.ts) ──

  /** Port from admin/contacts/actions.ts — syncMembersToGoogleContacts */
  syncMembersToGoogleContacts: protectedProcedure.mutation(async () => {
    // TODO: Requires Google Contacts integration
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message: "Requires Google Contacts integration",
    });
  }),

  /** Port from admin/contacts/actions.ts — getContactsSyncPreview */
  getContactsSyncPreview: protectedProcedure.query(async () => {
    // TODO: Requires Google Contacts integration
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message: "Requires Google Contacts integration",
    });
  }),
});
