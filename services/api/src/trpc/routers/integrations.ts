import { z } from "zod";

import { notImplementedOnFrozenTrpc } from "../not-implemented";
import { protectedProcedure, router } from "../trpc";

/**
 * Integrations router — Google OAuth and Documenso (frozen tRPC, ADR-054).
 *
 * Sources:
 *   - src/lib/google/actions.ts
 *   - src/lib/documenso/actions.ts
 */
export const integrationsRouter = router({
  getSignedGoogleAuthUrl: protectedProcedure
    .input(
      z.object({
        scopes: z.array(z.string()),
        returnUrl: z.string(),
        includeGrantedScopes: z.boolean().optional(),
      }),
    )
    .query(async () => {
      notImplementedOnFrozenTrpc("Google OAuth getSignedGoogleAuthUrl");
    }),

  createDocumensoSigningRequest: protectedProcedure
    .input(
      z.object({
        templateId: z.string(),
        recipientTemplateId: z.number(),
        signerEmail: z.string(),
        signerName: z.string(),
      }),
    )
    .mutation(async () => {
      notImplementedOnFrozenTrpc("Documenso createSigningRequest");
    }),

  createDocumensoTemplate: protectedProcedure
    .input(
      z.object({
        title: z.string(),
        fileContentBase64: z.string(),
        fileName: z.string(),
      }),
    )
    .mutation(async () => {
      notImplementedOnFrozenTrpc("Documenso createTemplate");
    }),

  getDocumensoPresignToken: protectedProcedure.query(async () => {
    notImplementedOnFrozenTrpc("Documenso getPresignToken");
  }),

  deleteDocumensoTemplate: protectedProcedure.input(z.object({ templateId: z.string() })).mutation(async () => {
    notImplementedOnFrozenTrpc("Documenso deleteTemplate");
  }),

  getDocumensoTemplateRecipientId: protectedProcedure.input(z.object({ templateId: z.string() })).query(async () => {
    notImplementedOnFrozenTrpc("Documenso getTemplateRecipientId");
  }),
});
