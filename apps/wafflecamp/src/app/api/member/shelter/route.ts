import type { NextRequest } from "next/server";

import { ApiClientError } from "@playaos/api-client";
import { z } from "zod";

import { apiError, apiSuccess, getAuthenticatedUser } from "@/lib/api/auth";
import {
  assertValidShelterData,
  assertValidShelterUpdate,
  isDimensionedType,
  isRvType,
  normalizeShelterUpdateForValidation,
  SHELTER_TYPES,
  type ShelterType,
} from "@/lib/contracts/shelters";
import { logError } from "@/lib/errors/logger";
import { notifyAdminsOfMemberChange } from "@/lib/notifications/logistics";
import { apiClientErrorResponse } from "@/lib/playaos/api-client-error-response";
import { authenticatePlayaosApi } from "@/lib/playaos/api-request";
import { getPlayaos } from "@/lib/playaos/client";
import { globalBackend, resolveBackend } from "@/lib/playaos/flag";
import { getProfileById } from "@/lib/queries";
import { calculateMemberFees, updateMemberFees } from "@/lib/services/fee-calculator";
import { createServiceClient } from "@/lib/supabase/server";
import type { TablesUpdate } from "@/types/database";

type ShelterUpdate = TablesUpdate<"shelters">;

const createShelterSchema = z.object({
  shelterType: z.enum(SHELTER_TYPES),
  name: z.string().max(100).optional().nullable(),
  maxOccupants: z.number().int().min(1).max(20).default(1),
  rvLengthFt: z.number().int().min(10).max(50).optional().nullable(),
  rvAmperage: z.number().int().optional().nullable(),
  shelterLengthFt: z.number().min(1).max(100).optional().nullable(),
  shelterWidthFt: z.number().min(1).max(100).optional().nullable(),
  shelterHeightFt: z.number().min(1).max(100).optional().nullable(),
  needsPower: z.boolean().default(false),
  needsPumping: z.boolean().default(false),
  shelterDescription: z.string().optional().nullable(),
});

const updateShelterSchema = z.object({
  shelterId: z.string().uuid(),
  name: z.string().max(100).optional().nullable(),
  maxOccupants: z.number().int().min(1).max(20).optional(),
  rvLengthFt: z.number().int().min(10).max(50).optional().nullable(),
  rvAmperage: z.number().int().optional().nullable(),
  shelterLengthFt: z.number().min(1).max(100).optional().nullable(),
  shelterWidthFt: z.number().min(1).max(100).optional().nullable(),
  shelterHeightFt: z.number().min(1).max(100).optional().nullable(),
  needsPower: z.boolean().optional(),
  needsPumping: z.boolean().optional(),
  shelterDescription: z.string().optional().nullable(),
});

/** The mobile app's chosen event, `?eventId=` (playa-0i3qp.11.83), as a scope. The API validates it. */
function requestScope(request: NextRequest): { eventId: string } | undefined {
  const eventId = new URL(request.url).searchParams.get("eventId");
  return eventId ? { eventId } : undefined;
}

const deleteShelterSchema = z.object({
  shelterId: z.string().uuid(),
});

/**
 * GET /api/member/shelter
 * Returns the current year's shelters and the authenticated member's assignment.
 */
export async function GET(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    if (resolveBackend("shelters") === "playaos") {
      const domains = playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "");
      const member = await domains.session.getCurrentMember();
      if (!member) return apiError("Unauthorized", 401);
      // Server-clock year only when the app sent no event, as before (playa-0i3qp.11.83).
      const page = await domains.shelters.getMemberPage(member.id, new Date().getFullYear(), requestScope(request));
      const rows = [...page.availableShelters].sort((a, b) => (a.name ?? "").localeCompare(b.name ?? ""));
      return apiSuccess({
        shelters: rows.map((row) => ({
          id: row.id,
          name: row.name,
          shelterType: row.shelter_type,
          maxOccupants: row.max_occupants,
          currentOccupants: row.members.length,
          isOwner: row.members.some((m) => m.id === member.id && m.is_owner),
        })),
        myAssignments: rows.flatMap((row) =>
          row.members
            .filter((m) => m.id === member.id)
            .map((m) => ({
              assignmentId: m.assignment_id,
              shelterId: row.id,
              isOwner: m.is_owner,
              status: m.status,
              shelter: {
                id: row.id,
                name: row.name,
                shelterType: row.shelter_type,
                maxOccupants: row.max_occupants,
                rvLengthFt: row.rv_length_ft,
                rvAmperage: row.rv_amperage,
                shelterLengthFt: row.shelter_length_ft,
                shelterWidthFt: row.shelter_width_ft,
                shelterHeightFt: row.shelter_height_ft,
                needsPower: row.needs_power,
                needsPumping: row.needs_pumping,
                shelterDescription: row.shelter_description,
              },
            })),
        ),
      });
    }
    const serviceClient = createServiceClient();
    const year = new Date().getFullYear();

    // Get user's shelter assignments
    const { data: assignments } = await serviceClient
      .from("shelter_assignments")
      .select(
        "id, shelter_id, is_owner, status, shelters(id, name, shelter_type, max_occupants, owner_user_id, rv_length_ft, rv_amperage, shelter_length_ft, shelter_width_ft, shelter_height_ft, needs_power, needs_pumping, shelter_description, year)",
      )
      .eq("user_id", user.id);

    // Filter to current year assignments
    const currentYearAssignments = (assignments || []).filter(
      (a) => (a.shelters as Record<string, unknown>)?.year === year,
    );

    // Get all shelters for the year (for browsing/joining)
    const { data: shelters } = await serviceClient
      .from("shelters")
      .select("id, name, shelter_type, max_occupants, owner_user_id, year, shelter_assignments(count)")
      .eq("year", year)
      .order("name");

    const shelterList = (shelters || []).map((s) => ({
      id: s.id,
      name: s.name,
      shelterType: s.shelter_type,
      maxOccupants: s.max_occupants,
      currentOccupants: s.shelter_assignments?.[0]?.count || 0,
      isOwner: s.owner_user_id === user.id,
    }));

    const myAssignments = currentYearAssignments.map((a) => {
      const shelter = a.shelters as Record<string, unknown>;
      return {
        assignmentId: a.id,
        shelterId: a.shelter_id,
        isOwner: a.is_owner,
        status: a.status,
        shelter: shelter
          ? {
              id: shelter.id,
              name: shelter.name,
              shelterType: shelter.shelter_type,
              maxOccupants: shelter.max_occupants,
              rvLengthFt: shelter.rv_length_ft,
              rvAmperage: shelter.rv_amperage,
              shelterLengthFt: shelter.shelter_length_ft,
              shelterWidthFt: shelter.shelter_width_ft,
              shelterHeightFt: shelter.shelter_height_ft,
              needsPower: shelter.needs_power,
              needsPumping: shelter.needs_pumping,
              shelterDescription: shelter.shelter_description,
            }
          : null,
      };
    });

    return apiSuccess({ shelters: shelterList, myAssignments });
  } catch (err) {
    if (err instanceof ApiClientError) return apiClientErrorResponse(err);
    logError(err, { action: "member/shelter" });
    return apiError("Failed to fetch shelters", 500);
  }
}

/**
 * POST /api/member/shelter
 * Creates a new shelter for the authenticated member.
 */
export async function POST(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const body = await request.json();
    const validated = createShelterSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const {
      shelterType,
      name,
      maxOccupants,
      rvLengthFt,
      rvAmperage,
      shelterLengthFt,
      shelterWidthFt,
      shelterHeightFt,
      needsPower,
      needsPumping,
      shelterDescription,
    } = validated.data;

    // Use DBC contract to validate shelter data
    assertValidShelterData({
      shelter_type: shelterType,
      name,
      max_occupants: maxOccupants,
      rv_length_ft: rvLengthFt ?? null,
      rv_amperage: rvAmperage ?? null,
      shelter_length_ft: shelterLengthFt ?? null,
      shelter_width_ft: shelterWidthFt ?? null,
      shelter_height_ft: shelterHeightFt ?? null,
      needs_power: needsPower,
      needs_pumping: needsPumping,
      shelter_description: shelterDescription ?? null,
    });

    if (resolveBackend("shelters") === "playaos") {
      const result = await (
        playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")
      ).shelters.create(user.id, {
        // Server-clock year only when the app sent no event, as before (playa-0i3qp.11.83).
        year: new Date().getFullYear(),
        scope: requestScope(request),
        name: name ?? "",
        shelterType,
        maxOccupants,
        rvLengthFt: rvLengthFt ?? null,
        rvAmperage: rvAmperage ?? null,
        shelterLengthFt: shelterLengthFt ?? null,
        shelterWidthFt: shelterWidthFt ?? null,
        shelterHeightFt: shelterHeightFt ?? null,
        needsPower,
        needsPumping,
        shelterDescription: shelterDescription ?? null,
      });
      return apiSuccess(result, 201);
    }
    const serviceClient = createServiceClient();
    const year = new Date().getFullYear();

    // Check if user already owns a shelter this year
    const { data: existingShelter } = await serviceClient
      .from("shelters")
      .select("id")
      .eq("owner_user_id", user.id)
      .eq("year", year)
      .single();

    if (existingShelter) {
      return apiError("You already have a shelter registered for this year", 409);
    }

    // Create shelter
    const { data: shelter, error: insertError } = await serviceClient
      .from("shelters")
      .insert({
        owner_user_id: user.id,
        name: name || null,
        shelter_type: shelterType,
        rv_length_ft: rvLengthFt ?? null,
        rv_amperage: rvAmperage ?? null,
        shelter_length_ft: shelterLengthFt ?? null,
        shelter_width_ft: shelterWidthFt ?? null,
        shelter_height_ft: shelterHeightFt ?? null,
        needs_power: needsPower,
        needs_pumping: needsPumping,
        shelter_description: shelterDescription || null,
        max_occupants: maxOccupants,
        year,
      })
      .select()
      .single();

    if (insertError || !shelter) throw insertError || new Error("Failed to create shelter");

    // Create owner assignment
    await serviceClient.from("shelter_assignments").insert({
      shelter_id: shelter.id,
      user_id: user.id,
      is_owner: true,
      status: "confirmed",
    });

    // Recalculate fees if RV/trailer
    if (isRvType(shelterType) && rvAmperage) {
      const fees = await calculateMemberFees(user.id, shelterType, rvAmperage, null);
      await updateMemberFees(user.id, fees.feeTierId, fees.finalAmount, fees.discountCodeId, "addon");
    }

    // Fire-and-forget admin notification
    const { data: profile } = await getProfileById(serviceClient, user.id, "name");
    notifyAdminsOfMemberChange({
      memberName: profile?.name || "A member",
      memberId: user.id,
      changeType: "Shelter",
      changeDetails: [`Registered a new ${shelterType} shelter: "${name || "Unnamed"}"`],
    });

    return apiSuccess({ shelterId: shelter.id }, 201);
  } catch (err) {
    if (err instanceof ApiClientError) return apiClientErrorResponse(err);
    logError(err, { action: "member/shelter" });
    const message = err instanceof Error ? err.message : "Failed to create shelter";
    return apiError(message, 500);
  }
}

/**
 * PATCH /api/member/shelter
 * Updates an existing shelter (owner only).
 */
export async function PATCH(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const body = await request.json();
    const validated = updateShelterSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { shelterId, ...updateFields } = validated.data;
    if (resolveBackend("shelters") === "playaos") {
      await (playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")).shelters.update(
        user.id,
        shelterId,
        {
          name: updateFields.name,
          max_occupants: updateFields.maxOccupants,
          rv_length_ft: updateFields.rvLengthFt,
          rv_amperage: updateFields.rvAmperage,
          shelter_length_ft: updateFields.shelterLengthFt,
          shelter_width_ft: updateFields.shelterWidthFt,
          shelter_height_ft: updateFields.shelterHeightFt,
          needs_power: updateFields.needsPower,
          needs_pumping: updateFields.needsPumping,
          shelter_description: updateFields.shelterDescription,
        },
      );
      return apiSuccess({ success: true });
    }
    const serviceClient = createServiceClient();

    // Verify user owns this shelter
    const { data: shelter } = await serviceClient
      .from("shelters")
      .select(
        "id, owner_user_id, shelter_type, shelter_length_ft, shelter_width_ft, shelter_height_ft, shelter_description",
      )
      .eq("id", shelterId)
      .single();

    if (!shelter) return apiError("Shelter not found", 404);
    if (shelter.owner_user_id !== user.id) return apiError("You can only edit your own shelter", 403);

    // Validate update via DBC contract
    const shelterType = shelter.shelter_type as ShelterType;
    const normalizedUpdate = normalizeShelterUpdateForValidation(
      shelterType,
      {
        shelter_length_ft: shelter.shelter_length_ft,
        shelter_width_ft: shelter.shelter_width_ft,
        shelter_height_ft: shelter.shelter_height_ft,
        shelter_description: shelter.shelter_description,
      },
      {
        name: updateFields.name,
        max_occupants: updateFields.maxOccupants,
        rv_length_ft: updateFields.rvLengthFt,
        rv_amperage: updateFields.rvAmperage,
        shelter_length_ft: updateFields.shelterLengthFt,
        shelter_width_ft: updateFields.shelterWidthFt,
        shelter_height_ft: updateFields.shelterHeightFt,
        needs_power: updateFields.needsPower,
        needs_pumping: updateFields.needsPumping,
        shelter_description: updateFields.shelterDescription,
      },
    );
    assertValidShelterUpdate(shelterType, normalizedUpdate);

    // Build snake_case update object
    const updates: ShelterUpdate = {};
    if (updateFields.name !== undefined) updates.name = updateFields.name || null;
    if (updateFields.maxOccupants !== undefined) updates.max_occupants = updateFields.maxOccupants;
    if (isRvType(shelterType)) {
      if (updateFields.rvLengthFt !== undefined) updates.rv_length_ft = updateFields.rvLengthFt;
      if (updateFields.rvAmperage !== undefined) updates.rv_amperage = updateFields.rvAmperage;
      if (updateFields.rvAmperage) {
        const fees = await calculateMemberFees(user.id, "rv", updateFields.rvAmperage, null);
        await updateMemberFees(user.id, fees.feeTierId, fees.finalAmount, fees.discountCodeId, "addon");
      }
    }
    if (isDimensionedType(shelterType as ShelterType)) {
      if (updateFields.shelterLengthFt !== undefined) updates.shelter_length_ft = updateFields.shelterLengthFt;
      if (updateFields.shelterWidthFt !== undefined) updates.shelter_width_ft = updateFields.shelterWidthFt;
      if (updateFields.shelterHeightFt !== undefined) updates.shelter_height_ft = updateFields.shelterHeightFt;
    }
    if (["car", "truck", "van"].includes(shelterType)) {
      if (updateFields.needsPower !== undefined) updates.needs_power = updateFields.needsPower;
      if (updateFields.needsPumping !== undefined) updates.needs_pumping = updateFields.needsPumping;
    }
    if (shelterType === "other" && updateFields.shelterDescription !== undefined) {
      updates.shelter_description = updateFields.shelterDescription ?? null;
    }

    if (Object.keys(updates).length === 0) {
      return apiError("No fields to update", 400);
    }

    const { error: updateError } = await serviceClient.from("shelters").update(updates).eq("id", shelterId);
    if (updateError) throw updateError;

    // Fire-and-forget admin notification
    const { data: profile } = await getProfileById(serviceClient, user.id, "name");
    notifyAdminsOfMemberChange({
      memberName: profile?.name || "A member",
      memberId: user.id,
      changeType: "Shelter",
      changeDetails: [`Updated their ${shelterType} shelter`],
    });

    return apiSuccess({ success: true });
  } catch (err) {
    if (err instanceof ApiClientError) return apiClientErrorResponse(err);
    logError(err, { action: "member/shelter" });
    const message = err instanceof Error ? err.message : "Failed to update shelter";
    return apiError(message, 500);
  }
}

/**
 * DELETE /api/member/shelter
 * Deletes the authenticated member's shelter (owner only).
 * Body: { shelterId: string }
 */
export async function DELETE(request: NextRequest) {
  const playaosAuth = globalBackend() === "playaos" ? await authenticatePlayaosApi(request, false) : null;
  if (playaosAuth instanceof Response) return playaosAuth;
  const { user, error } = playaosAuth ? { user: playaosAuth.member, error: null } : await getAuthenticatedUser(request);
  if (error || !user) return apiError(error || "Unauthorized", 401);

  try {
    const body = await request.json();
    const validated = deleteShelterSchema.safeParse(body);
    if (!validated.success) return apiError(validated.error.issues[0].message, 400);

    const { shelterId } = validated.data;
    if (resolveBackend("shelters") === "playaos") {
      await (playaosAuth?.domains ?? getPlayaos(request.headers.get("authorization")?.slice(7) ?? "")).shelters.delete(
        user.id,
        shelterId,
        requestScope(request),
      );
      return apiSuccess({ success: true });
    }
    const serviceClient = createServiceClient();

    // Verify user owns this shelter
    const { data: shelter } = await serviceClient
      .from("shelters")
      .select("id, owner_user_id, shelter_type, rv_amperage, name")
      .eq("id", shelterId)
      .single();

    if (!shelter) return apiError("Shelter not found", 404);
    if (shelter.owner_user_id !== user.id) return apiError("You can only delete your own shelter", 403);

    // Clean up RV/trailer addon fee assignment
    if (isRvType(shelter.shelter_type as ShelterType)) {
      await serviceClient
        .from("fee_assignments")
        .delete()
        .eq("user_id", user.id)
        .eq("fee_type", "addon")
        .eq("year", new Date().getFullYear());
    }

    // Delete shelter (assignments cascade)
    const { error: deleteError } = await serviceClient.from("shelters").delete().eq("id", shelterId);
    if (deleteError) throw deleteError;

    // Fire-and-forget admin notification
    const { data: profile } = await getProfileById(serviceClient, user.id, "name");
    notifyAdminsOfMemberChange({
      memberName: profile?.name || "A member",
      memberId: user.id,
      changeType: "Shelter",
      changeDetails: [`Deleted their ${shelter.shelter_type} shelter "${shelter.name || "Unnamed"}"`],
    });

    return apiSuccess({ success: true });
  } catch (err) {
    if (err instanceof ApiClientError) return apiClientErrorResponse(err);
    logError(err, { action: "member/shelter" });
    const message = err instanceof Error ? err.message : "Failed to delete shelter";
    return apiError(message, 500);
  }
}
