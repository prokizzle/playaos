import { NextResponse } from "next/server";

import { z } from "zod";

import { provisionSupabaseOAuthClient } from "../../../../../lib/supabase/oauth-admin";
import { timingSafeEqual } from "node:crypto";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const noStoreHeaders = {
  "Cache-Control": "no-store",
  Pragma: "no-cache",
};

const createOAuthClientSchema = z
  .object({
    // Nullable for the org-less `mcp_personal` client (PLA-961 / ADR-055 Slice 1).
    orgId: z
      .string()
      .uuid()
      .nullish()
      .transform((v) => v ?? null),
    label: z.string().trim().min(1),
    clientType: z.enum(["public", "confidential", "mcp_personal"]),
    redirectUris: z.array(z.string().url()).min(1),
    requiresShortSession: z.boolean().default(false),
    clientSecretRef: z.string().trim().min(1).optional(),
  })
  .superRefine((data, ctx) => {
    if (data.clientType !== "confidential" && data.clientSecretRef) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "clientSecretRef is only valid for confidential OAuth clients",
        path: ["clientSecretRef"],
      });
    }
    if (data.clientType === "confidential" && !data.clientSecretRef) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "clientSecretRef is required for confidential OAuth clients",
        path: ["clientSecretRef"],
      });
    }
    // Bind org-nullness to the client kind exactly: personal MCP clients are
    // org-less; every other kind is org-scoped.
    if (data.clientType !== "mcp_personal" && data.orgId == null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "orgId is required for public and confidential OAuth clients",
        path: ["orgId"],
      });
    }
    if (data.clientType === "mcp_personal" && data.orgId != null) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: "mcp_personal OAuth clients must be org-less (omit orgId)",
        path: ["orgId"],
      });
    }
  });

function hasValidAdminToken(request: Request): boolean {
  const expected = process.env.AUTH_ADMIN_API_TOKEN;
  if (!expected) return false;
  const actual = request.headers.get("authorization");
  const expectedHeader = `Bearer ${expected}`;
  if (!actual || actual.length !== expectedHeader.length) return false;
  return timingSafeEqual(Buffer.from(actual), Buffer.from(expectedHeader));
}

function json(data: unknown, init: ResponseInit) {
  return NextResponse.json(data, { ...init, headers: { ...noStoreHeaders, ...init.headers } });
}

export async function POST(request: Request) {
  if (!hasValidAdminToken(request)) {
    return json({ error: "unauthorized" }, { status: 401 });
  }

  const body: unknown = await request.json().catch(() => null);
  const parsed = createOAuthClientSchema.safeParse(body);
  if (!parsed.success) {
    return json(
      { error: "invalid_request", message: parsed.error.issues[0]?.message ?? "Invalid request" },
      { status: 400 },
    );
  }

  try {
    const result = await provisionSupabaseOAuthClient(parsed.data);
    return json(result, { status: 201 });
  } catch (err) {
    // biome-ignore lint/suspicious/noConsole: server-side admin route observability
    console.error("[auth-app]", "OAuth client provisioning failed", err);
    return json({ error: "provisioning_failed" }, { status: 502 });
  }
}
