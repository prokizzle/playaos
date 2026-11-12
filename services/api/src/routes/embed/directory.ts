import type { NextRequest } from "next/server";

import { adminTeamScopeOf, directoryDisplayName, getDirectoryMemberDetail, listDirectoryProfiles } from "@playa-os/db";
import {
  canAccessDirectoryInScope,
  type DirectoryScope,
  getDirectoryAttendance,
} from "@playa-os/portal-data/members/directory";
import { authenticateEmbedSubmissionRequest } from "@playa-os/portal-infra/embed/auth";
import { type Context, Hono } from "hono";
import { z } from "zod";

import { ValidationError } from "../../lib/errors";
import { eventScopeQuery, rejectInvalidScopeParams, resolveEmbedYearedEventScope } from "../../lib/event-scope";

const ScopeQuerySchema = z.object(eventScopeQuery);

const DirectoryMemberSchema = z.object({
  id: z.string(),
  displayName: z.string(),
  photoUrl: z.string().nullable(),
  homeCity: z.string().nullable(),
  role: z.string(),
  adminTitle: z.string().nullable(),
  is747: z.boolean(),
});

const DirectoryMemberDetailSchema = DirectoryMemberSchema.extend({
  bio: z.string().nullable(),
  socialMedia: z.record(z.string(), z.string()).nullable(),
  arrivalDate: z.string().nullable(),
  departureDate: z.string().nullable(),
  yearsAttended: z.array(z.number()),
});

/**
 * Auth for the member-facing embed directory: ES256 popup token via
 * authenticateEmbedSubmissionRequest (X-Camp-Key + Bearer) and a non-null profileId (member auth).
 * Then the scope (ADR-128, ADR-132, playa-0i3qp.11.73): optional `eventId` / `year` query params
 * resolve like any member embed read. An explicit event wins, a year with several published events
 * is 409 EVENT_REQUIRED, and no params read the configured camp year, never the server clock.
 * Directory access is paid base dues in that scope (admins always). Profile status is not
 * checked, as in the portal directory.
 */
async function authorizeDirectory(
  c: Context,
): Promise<{ orgId: string; profileId: string; scope: DirectoryScope } | { response: Response }> {
  const auth = await authenticateEmbedSubmissionRequest(c.req.raw as unknown as NextRequest);
  if (auth.error !== null) {
    return { response: c.json({ error: auth.error, code: "auth" }, auth.status) };
  }
  if (!auth.profileId) {
    return { response: c.json({ error: "Member authentication required", code: "member_required" }, 401) };
  }
  const params = ScopeQuerySchema.safeParse({ eventId: c.req.query("eventId"), year: c.req.query("year") });
  if (!params.success) {
    // Throws the standard 400 { error, code, fields } envelope; the throw below only narrows the type.
    rejectInvalidScopeParams(params);
    throw new ValidationError("Invalid request parameters");
  }
  const scope = await resolveEmbedYearedEventScope(auth.orgId, params.data);
  if (!(await canAccessDirectoryInScope(auth.orgId, auth.profileId, scope))) {
    return { response: c.json({ error: "Directory access requires paid dues", code: "dues_required" }, 403) };
  }
  return { orgId: auth.orgId, profileId: auth.profileId, scope };
}

/**
 * Member-facing embed directory. Returns the caller-org's directory; safe-projects
 * only display fields — no PII. Socials on the detail view are gated by the target
 * member's showSocialsInDirectory.
 */
const embedDirectory = new Hono();

embedDirectory.get("/", async (c) => {
  const authed = await authorizeDirectory(c);
  if ("response" in authed) return authed.response;

  // Optional filters (Slice 2): ?search=<name substring> and ?attending=true
  // (members attending the resolved scope: the event's participations, else the camp year's).
  const search = c.req.query("search")?.trim() || undefined;
  const attendingProfileIds =
    c.req.query("attending") === "true"
      ? [...(await getDirectoryAttendance(authed.orgId, authed.scope)).keys()]
      : undefined;
  const rows = await listDirectoryProfiles(
    authed.orgId,
    { search, profileIds: attendingProfileIds },
    adminTeamScopeOf(authed.scope),
  );
  const members = rows.map((r) =>
    DirectoryMemberSchema.parse({
      id: r.id,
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

// Per-member detail (Slice 3): bio, arrival/departure in the resolved scope, camp-year
// history + year badges, and socials (only when the member allows it).
embedDirectory.get("/:memberId", async (c) => {
  const authed = await authorizeDirectory(c);
  if ("response" in authed) return authed.response;

  // profiles.id is a UUID — reject a malformed id with the same 404 rather than
  // letting Postgres raise an "invalid input syntax for type uuid" 500.
  const memberId = c.req.param("memberId");
  const notFound = () => c.json({ error: "Member not found", code: "not_found" }, 404);
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(memberId)) {
    return notFound();
  }

  const detail = await getDirectoryMemberDetail(authed.orgId, memberId, adminTeamScopeOf(authed.scope));
  if (!detail) {
    return notFound();
  }
  const dates = (await getDirectoryAttendance(authed.orgId, authed.scope, memberId)).get(memberId);

  return c.json(
    DirectoryMemberDetailSchema.parse({
      id: detail.id,
      displayName: directoryDisplayName(detail.name, detail.playaName, detail.directoryNameDisplay),
      photoUrl: detail.profilePhotoPath,
      homeCity: detail.homeCity,
      role: detail.role ?? "member",
      adminTitle: detail.adminTitle,
      is747: detail.is747,
      bio: detail.bio,
      socialMedia: detail.socialMedia,
      arrivalDate: dates?.arrivalDate ?? null,
      departureDate: dates?.departureDate ?? null,
      yearsAttended: detail.yearsAttended,
    }),
    200,
  );
});

export { embedDirectory };
