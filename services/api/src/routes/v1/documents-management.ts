import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createDocumentUploadUrl,
  DocumentOperationError,
  deleteDocumentSignature,
  getContractSections,
  memberDocumentPage,
  renderDocumentContract,
  saveContractSections,
  signatureDownloadUrl,
  sourceDocumentDownloadUrl,
} from "@playa-os/portal-data/documents/admin";
import { getActiveCampYear } from "@playa-os/portal-data/queries/active-year";

import { NotFoundError, ValidationError } from "../../lib/errors";
import { requireApiScope } from "../../middleware/api-key-auth";
import { isAdminMember, requireMember } from "../../middleware/member-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const errorSchema = z.object({ error: z.string(), code: z.string() });
const errors = {
  400: { content: { "application/json": { schema: errorSchema } }, description: "Validation error" },
  401: { content: { "application/json": { schema: errorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: errorSchema } }, description: "Forbidden" },
  404: { content: { "application/json": { schema: errorSchema } }, description: "Not found" },
  429: rateLimit429(errorSchema),
};
const section = z.object({
  id: z.string().uuid().optional(),
  title: z.string().trim().min(1),
  bodyHtml: z.string(),
  sortOrder: z.number().int().nonnegative(),
});
const identity = z.object({ id: z.string().uuid() });
const common = { tags: ["Documents"], security: [{ apiKey: [], memberToken: [] }] };
async function documentOperation<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    if (error instanceof DocumentOperationError) {
      if (error.code === "not_found") throw new NotFoundError(error.message);
      throw new ValidationError(error.message);
    }
    throw error;
  }
}
export const documentManagementRouter = new OpenAPIHono();
documentManagementRouter.use("*", ...withApiKeyAndMember());

documentManagementRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/documents/upload-url",
    summary: "Create a direct document upload URL",
    request: {
      body: {
        required: true,
        content: {
          "application/json": { schema: z.object({ fileName: z.string().min(1).max(255), contentType: z.string() }) },
        },
      },
    },
    responses: {
      200: {
        content: {
          "application/json": {
            schema: z.object({ uploadUrl: z.string(), path: z.string(), token: z.string(), key: z.string() }),
          },
        },
        description: "Upload descriptor",
      },
      ...errors,
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "documents:write");
    requireAdminMember(c);
    return c.json(await documentOperation(() => createDocumentUploadUrl(orgId, c.req.valid("json"))), 200);
  },
);
documentManagementRouter.openapi(
  createRoute({
    ...common,
    method: "post",
    path: "/documents/source-download-url",
    summary: "Download an accessible source document",
    request: {
      body: {
        required: true,
        content: {
          "application/json": { schema: z.object({ filePath: z.string().min(1), download: z.boolean().optional() }) },
        },
      },
    },
    responses: {
      200: { content: { "application/json": { schema: z.object({ url: z.string() }) } }, description: "Signed URL" },
      ...errors,
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "documents:read");
    const member = requireMember(c);
    const admin = isAdminMember(member);
    if (admin) requireAdminMember(c);
    return c.json(
      await documentOperation(() => sourceDocumentDownloadUrl({ orgId, ...c.req.valid("json"), admin })),
      200,
    );
  },
);
for (const method of ["get", "put"] as const) {
  if (method === "get") {
    documentManagementRouter.openapi(
      createRoute({
        ...common,
        method,
        path: "/documents/{id}/sections",
        summary: "Get contract sections",
        request: { params: identity },
        responses: {
          200: { content: { "application/json": { schema: z.array(section) } }, description: "Sections" },
          ...errors,
        },
      }),
      async (c) => {
        const { orgId } = requireApiScope(c, "documents:read");
        requireAdminMember(c);
        return c.json(await documentOperation(() => getContractSections(orgId, c.req.valid("param").id)), 200);
      },
    );
  } else {
    documentManagementRouter.openapi(
      createRoute({
        ...common,
        method,
        path: "/documents/{id}/sections",
        summary: "Replace contract sections",
        request: {
          params: identity,
          body: {
            required: true,
            content: { "application/json": { schema: z.object({ sections: z.array(section).min(1).max(100) }) } },
          },
        },
        responses: {
          200: { content: { "application/json": { schema: z.array(section) } }, description: "Sections" },
          ...errors,
        },
      }),
      async (c) => {
        const { orgId } = requireApiScope(c, "documents:write");
        requireAdminMember(c);
        return c.json(
          await documentOperation(() =>
            saveContractSections(orgId, c.req.valid("param").id, c.req.valid("json").sections),
          ),
          200,
        );
      },
    );
  }
}
documentManagementRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/documents/{id}/render",
    summary: "Render a camp contract",
    request: { params: identity },
    responses: {
      200: {
        content: { "application/json": { schema: z.object({ html: z.string() }) } },
        description: "Rendered contract",
      },
      ...errors,
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "documents:read");
    requireAdminMember(c);
    return c.json(await documentOperation(() => renderDocumentContract(orgId, c.req.valid("param").id)), 200);
  },
);
documentManagementRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/documents/signatures/{id}/download-url",
    summary: "Download an own or admin-accessible signature",
    request: { params: identity },
    responses: {
      200: {
        content: { "application/json": { schema: z.object({ url: z.string(), fileName: z.string() }) } },
        description: "Signature URL",
      },
      ...errors,
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "documents:read");
    const member = requireMember(c);
    const admin = isAdminMember(member);
    if (admin) requireAdminMember(c);
    return c.json(
      await documentOperation(() =>
        signatureDownloadUrl({ orgId, id: c.req.valid("param").id, profileId: member.profileId, admin }),
      ),
      200,
    );
  },
);
documentManagementRouter.openapi(
  createRoute({
    ...common,
    method: "delete",
    path: "/documents/signatures/{id}",
    summary: "Delete a signature and its stored artifacts",
    request: { params: identity },
    responses: {
      200: {
        content: { "application/json": { schema: z.object({ id: z.string(), deleted: z.literal(true) }) } },
        description: "Deleted",
      },
      ...errors,
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "documents:write");
    requireAdminMember(c);
    return c.json(await documentOperation(() => deleteDocumentSignature(orgId, c.req.valid("param").id)), 200);
  },
);

const memberDocumentFields = {
  id: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  filePath: z.string().nullable(),
  externalUrl: z.string().nullable(),
};
documentManagementRouter.openapi(
  createRoute({
    ...common,
    method: "get",
    path: "/members/documents/page",
    summary: "Member documents and own signatures",
    request: { query: z.object({ year: z.coerce.number().int().min(2000).max(2100).optional() }) },
    responses: {
      200: {
        description: "Member document page",
        content: {
          "application/json": {
            schema: z.object({
              defaultLegalName: z.string(),
              documents: z.array(
                z.object({
                  ...memberDocumentFields,
                  documentType: z.string(),
                  deadline: z.string().nullable(),
                  htmlContent: z.string().nullable(),
                  signatureId: z.string().nullable(),
                  isSigned: z.boolean(),
                  signedAt: z.string().nullable(),
                }),
              ),
              pastYearGroups: z.array(
                z.object({ year: z.number(), documents: z.array(z.object(memberDocumentFields)) }),
              ),
            }),
          },
        },
      },
      ...errors,
    },
  }),
  async (c) => {
    const { orgId } = requireApiScope(c, "documents:read");
    const member = requireMember(c);
    const year = c.req.valid("query").year ?? (await getActiveCampYear(orgId));
    return c.json(await documentOperation(() => memberDocumentPage(orgId, member.profileId, year)), 200);
  },
);
