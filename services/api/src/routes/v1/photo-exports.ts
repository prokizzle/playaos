import { createRoute, OpenAPIHono, z } from "@hono/zod-openapi";
import {
  createMemberPhotoExportJob,
  getMemberPhotoExportDownloadUrl,
  getMemberPhotoExportJob,
  listMemberPhotoExportJobs,
} from "@playa-os/portal-data/members/photo-export";

import { requireApiScope } from "../../middleware/api-key-auth";
import { requireAdminMember } from "../../middleware/require-admin-member";
import { withApiKeyAndMember } from "../../middleware/with-api-key";
import { rateLimit429 } from "./shared/rate-limit-response";

const ErrorSchema = z.object({ error: z.string(), code: z.string() }).openapi("PhotoExportsError");

const PhotoExportJobSchema = z
  .object({
    id: z.string().uuid(),
    status: z.string(),
    fileName: z.string(),
    totalMembers: z.number().int(),
    photosIncluded: z.number().int(),
    photosMissing: z.number().int(),
    photosFailed: z.number().int(),
    fileSizeBytes: z.number().nullable(),
    errorMessage: z.string().nullable(),
    createdAt: z.string(),
    completedAt: z.string().nullable(),
    startedAt: z.string().nullable(),
  })
  .openapi("PhotoExportJob");

const CreateBodySchema = z
  .object({
    role: z.string().optional(),
    status: z.string().optional(),
    search: z.string().optional(),
    attending: z.enum(["true", "all"]).optional(),
    year: z.number().int().min(2000).max(2100).optional(),
  })
  .openapi("CreatePhotoExportBody");

function presentJob(job: {
  id: string;
  status: string;
  fileName: string;
  totalMembers: number;
  photosIncluded: number;
  photosMissing: number;
  photosFailed: number;
  fileSizeBytes: number | null;
  errorMessage: string | null;
  createdAt: string;
  completedAt: string | null;
  startedAt?: string | null;
}) {
  return {
    id: job.id,
    status: job.status,
    fileName: job.fileName,
    totalMembers: job.totalMembers,
    photosIncluded: job.photosIncluded,
    photosMissing: job.photosMissing,
    photosFailed: job.photosFailed,
    fileSizeBytes: job.fileSizeBytes,
    errorMessage: job.errorMessage,
    createdAt: job.createdAt,
    completedAt: job.completedAt,
    startedAt: job.startedAt ?? null,
  };
}

const errorResponses = {
  401: { content: { "application/json": { schema: ErrorSchema } }, description: "Unauthorized" },
  403: { content: { "application/json": { schema: ErrorSchema } }, description: "Forbidden" },
  429: rateLimit429(ErrorSchema),
};

const createRouteDef = createRoute({
  method: "post",
  path: "/photo-exports",
  tags: ["Photo Exports"],
  summary: "Request a member-photo ZIP export",
  description:
    "Admin-only (PLA-1217). Resolves the members-list filter into the job, enqueues the build, and returns the queued job. Poll it, then use `/download` for a signed URL.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { body: { content: { "application/json": { schema: CreateBodySchema } }, required: true } },
  responses: {
    201: { content: { "application/json": { schema: PhotoExportJobSchema } }, description: "Queued" },
    ...errorResponses,
  },
});

const listRoute = createRoute({
  method: "get",
  path: "/photo-exports",
  tags: ["Photo Exports"],
  summary: "List member-photo exports",
  description: "Admin-only (PLA-1217). Most recent first.",
  security: [{ apiKey: [], memberToken: [] }],
  responses: {
    200: {
      content: { "application/json": { schema: z.array(PhotoExportJobSchema) } },
      description: "Exports",
    },
    ...errorResponses,
  },
});

const getRoute = createRoute({
  method: "get",
  path: "/photo-exports/{jobId}",
  tags: ["Photo Exports"],
  summary: "Get a member-photo export",
  description: "Admin-only (PLA-1217).",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ jobId: z.string().uuid() }) },
  responses: {
    200: { content: { "application/json": { schema: PhotoExportJobSchema } }, description: "Export" },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not found" },
    ...errorResponses,
  },
});

const downloadRoute = createRoute({
  method: "get",
  path: "/photo-exports/{jobId}/download",
  tags: ["Photo Exports"],
  summary: "Signed download URL for a completed export",
  description: "Admin-only (PLA-1217). 404 until the archive is completed.",
  security: [{ apiKey: [], memberToken: [] }],
  request: { params: z.object({ jobId: z.string().uuid() }) },
  responses: {
    200: {
      content: { "application/json": { schema: z.object({ url: z.string(), fileName: z.string() }) } },
      description: "Signed URL",
    },
    404: { content: { "application/json": { schema: ErrorSchema } }, description: "Not ready / not found" },
    ...errorResponses,
  },
});

export const photoExportsRouter = new OpenAPIHono();

photoExportsRouter.use("*", ...withApiKeyAndMember());

photoExportsRouter.openapi(createRouteDef, async (c) => {
  const { orgId } = requireApiScope(c, "members:write");
  const actor = requireAdminMember(c);
  const body = c.req.valid("json");
  const job = await createMemberPhotoExportJob({ orgId, profileId: actor.profileId, filters: body });
  const created = await getMemberPhotoExportJob(orgId, job.id, actor.profileId);
  if (!created) throw new Error("Photo export job vanished after insert");
  return c.json(presentJob(created), 201);
});

photoExportsRouter.openapi(listRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const actor = requireAdminMember(c);
  const jobs = await listMemberPhotoExportJobs(orgId, 20, actor.profileId);
  return c.json(
    jobs.map((job) => presentJob(job)),
    200,
  );
});

photoExportsRouter.openapi(getRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const actor = requireAdminMember(c);
  const { jobId } = c.req.valid("param");
  const job = await getMemberPhotoExportJob(orgId, jobId, actor.profileId);
  if (!job) return c.json({ error: "Export not found", code: "NOT_FOUND" }, 404);
  return c.json(presentJob(job), 200);
});

photoExportsRouter.openapi(downloadRoute, async (c) => {
  const { orgId } = requireApiScope(c, "members:read");
  const actor = requireAdminMember(c);
  const { jobId } = c.req.valid("param");
  const url = await getMemberPhotoExportDownloadUrl(orgId, jobId, actor.profileId);
  if (!url) return c.json({ error: "Export not ready", code: "NOT_FOUND" }, 404);
  const job = await getMemberPhotoExportJob(orgId, jobId, actor.profileId);
  if (!job) return c.json({ error: "Export not found", code: "NOT_FOUND" }, 404);
  return c.json({ url, fileName: job.fileName }, 200);
});
