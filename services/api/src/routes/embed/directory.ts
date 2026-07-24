import type { NextRequest } from "next/server";

import { canAccessMemberDirectory, directoryDisplayName, listDirectoryProfiles } from "@playa-os/db";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { Hono } from "hono";
import { z } from "zod";

const DirectoryMemberSchema = z.object({
  displayName: z.string(),
  photoUrl: z.string().nullable(),
  homeCity: z.string().nullable(),
  role: z.string(),
  adminTitle: z.string().nullable(),
  is747: z.boolean(),
});

/**
 * Member-facing embed directory. Auth = ES256 popup token via
 * authenticateEmbedSubmissionRequest (X-Camp-Key + Bearer). Returns the
 * caller-org's directory; requires a non-null profileId (member auth).
 * Safe-projects only display fields — no PII.
 */
const embedDirectory = new Hono();

embedDirectory.get("/", async (c) => {
  const auth = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return c.json({ error: auth.error, code: "auth" }, auth.status);
  }
  if (!auth.profileId) {
    return c.json({ error: "Member authentication required", code: "member_required" }, 401);
  }

  const canAccessDirectory = await canAccessMemberDirectory(auth.orgId, auth.profileId);
  if (!canAccessDirectory) {
    return c.json({ error: "Directory access requires paid dues", code: "dues_required" }, 403);
  }

  // Optional filters (Slice 2): ?search=<name substring> and ?attending=true
  // (members marked attending for the active camp year).
  const search = c.req.query("search")?.trim() || undefined;
  const attendingOnly = c.req.query("attending") === "true";
  const rows = await listDirectoryProfiles(auth.orgId, { search, attendingOnly });
  const members = rows.map((r) =>
    DirectoryMemberSchema.parse({
      displayName: directoryDisplayName(r.name, r.playaName, r.directoryNameDisplay),
      // profilePhotoPath already stores a full public URL (portal photo route persists
      // getPublicUrl(...)), so pass it through — do NOT re-wrap with getPublicUrl.
      photoUrl: r.profilePhotoPath,
      homeCity: r.homeCity,
      role: r.role ?? "member",
      adminTitle: r.adminTitle,
      is747: r.is747,
    }),
  );
  return c.json(members, 200);
});

export { embedDirectory };
