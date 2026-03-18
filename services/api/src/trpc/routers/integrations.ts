import { TRPCError } from "@trpc/server";
import { z } from "zod";

import { protectedProcedure, router } from "../trpc.js";

/**
 * Integrations router — Google OAuth and Documenso e-signature.
 *
 * Sources:
 *   - src/lib/google/actions.ts
 *   - src/lib/documenso/actions.ts
 */
export const integrationsRouter = router({
  // ---------------------------------------------------------------------------
  // Google — src/lib/google/actions.ts
  // ---------------------------------------------------------------------------

  /** Generate a Google OAuth authorization URL with HMAC-signed state. */
  getSignedGoogleAuthUrl: protectedProcedure
    .input(
      z.object({
        scopes: z.array(z.string()),
        returnUrl: z.string(),
        includeGrantedScopes: z.boolean().optional(),
      }),
    )
    .query(async () => {
      // TODO: Requires Google OAuth integration
      throw new TRPCError({
        code: "NOT_IMPLEMENTED",
        message: "Requires Google OAuth integration",
      });
    }),

  // ---------------------------------------------------------------------------
  // Documenso — src/lib/documenso/actions.ts
  // ---------------------------------------------------------------------------

  /** Create a Documenso signing request from a template. */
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
      // TODO: Requires Documenso integration
      throw new TRPCError({
        code: "NOT_IMPLEMENTED",
        message: "Requires Documenso integration",
      });
    }),

  /** Create a Documenso template from a PDF file. */
  createDocumensoTemplate: protectedProcedure
    .input(
      z.object({
        title: z.string(),
        fileContentBase64: z.string(),
        fileName: z.string(),
      }),
    )
    .mutation(async () => {
      // TODO: Requires Documenso integration
      throw new TRPCError({
        code: "NOT_IMPLEMENTED",
        message: "Requires Documenso integration",
      });
    }),

  /** Get a presign token for embedding Documenso components. */
  getDocumensoPresignToken: protectedProcedure.query(async () => {
    // TODO: Requires Documenso integration
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message: "Requires Documenso integration",
    });
  }),

  /** Delete a Documenso template. */
  deleteDocumensoTemplate: protectedProcedure.input(z.object({ templateId: z.string() })).mutation(async () => {
    // TODO: Requires Documenso integration
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message: "Requires Documenso integration",
    });
  }),

  /** Get the first recipient template ID for a Documenso template. */
  getDocumensoTemplateRecipientId: protectedProcedure.input(z.object({ templateId: z.string() })).query(async () => {
    // TODO: Requires Documenso integration
    throw new TRPCError({
      code: "NOT_IMPLEMENTED",
      message: "Requires Documenso integration",
    });
  }),
});
