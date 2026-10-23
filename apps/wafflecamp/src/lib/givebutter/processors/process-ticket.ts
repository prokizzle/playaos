import { EVENTS, track } from "@/lib/analytics";
import { TicketInviteEmail } from "@/lib/email/templates/ticket-invite";
import { activateIfPaid } from "@/lib/payments/activate-if-paid";
import { getProfileByEmail, getProfileById } from "@/lib/queries";
import type { GivebutterTicketPayload } from "@/lib/webhooks/givebutter";

import { beginGivebutterWebhookLog, getGivebutterActivityId, parseGivebutterRawPayload } from "./helpers";
import { categorizeGivebutterLineItem, determineGivebutterDuesType } from "./line-items";
import type { ProcessorDeps, ProcessorResult } from "./types";

type AttendeeProfile = { id: string; name: string | null; status: string | null };

const createMemberFromTicket = async (
  deps: ProcessorDeps,
  payload: GivebutterTicketPayload,
): Promise<AttendeeProfile> => {
  const { admin, sendEmail, logError, logInfo } = deps;
  const email = payload.data.email.toLowerCase();

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    email_confirm: true,
    user_metadata: {
      name: `${payload.data.first_name ?? ""} ${payload.data.last_name ?? ""}`.trim() || payload.data.name,
      first_name: payload.data.first_name,
      last_name: payload.data.last_name,
    },
  });

  let userId: string;
  let isDedup = false;

  if (createError) {
    const isDuplicateUser =
      "code" in createError && createError.code === "email_exists"
        ? true
        : createError.message.toLowerCase().includes("already been registered");
    if (!isDuplicateUser) {
      throw new Error(`Failed to create auth user for ${email}: ${createError.message}`);
    }

    const { data: existing } = await getProfileByEmail(admin, email, "id, name, status");
    if (!existing) throw new Error(`Profile not found for existing user ${email}`);
    userId = existing.id;
    isDedup = true;

    const { error: healError } = await admin
      .from("profiles")
      .update({
        first_name: payload.data.first_name || undefined,
        last_name: payload.data.last_name || undefined,
        role: "member",
        status: "active",
      })
      .eq("id", userId);
    if (healError) {
      logError(healError, { action: "createMemberFromTicket.healProfile", extra: { email } });
      throw new Error(`Failed to heal profile for ${email}: ${healError.message}`);
    }
  } else {
    userId = created.user.id;

    const { error: profileError } = await admin
      .from("profiles")
      .update({
        first_name: payload.data.first_name || undefined,
        last_name: payload.data.last_name || undefined,
        role: "member",
        status: "active",
      })
      .eq("id", userId);

    if (profileError) {
      logError(profileError, { action: "createMemberFromTicket.updateProfile", extra: { email } });
      const { error: deleteError } = await admin.auth.admin.deleteUser(userId);
      if (deleteError) {
        logError(deleteError, { action: "createMemberFromTicket.deleteUser", extra: { email, userId } });
      }
      throw new Error(`Failed to update profile for ${email}: ${profileError.message}`);
    }
  }

  const { data: linkData, error: linkError } = await admin.auth.admin.generateLink({
    type: "magiclink",
    email,
  });

  if (linkError || !linkData?.properties?.action_link) {
    logError(linkError ?? new Error("generateLink returned no action_link"), {
      action: "createMemberFromTicket.generateLink",
      extra: { email, userId },
    });
    throw new Error(`Failed to generate magic link for ${email}`);
  }

  const signInUrl = linkData.properties.action_link;
  const firstName = payload.data.first_name?.trim() || payload.data.name?.split(" ")[0]?.trim() || "there";

  const emailResult = await sendEmail({
    to: email,
    memberId: userId,
    emailType: "ticket_invite",
    subject: `Your ${payload.data.title} ticket is ready — set up your account`,
    react: TicketInviteEmail({
      firstName,
      ticketTitle: payload.data.title,
      signInUrl,
    }),
  });

  if (!emailResult.success) {
    logError(new Error(emailResult.error ?? "sendEmail returned success=false"), {
      action: "createMemberFromTicket.sendEmail",
      extra: { email, userId },
    });
  }

  logInfo(
    isDedup
      ? `Re-invited existing member from Givebutter ticket: ${email}`
      : `Created new member from Givebutter ticket: ${email}`,
    { action: "createMemberFromTicket", extra: { userId, ticketTitle: payload.data.title } },
  );

  const { data: profile } = await getProfileById(admin, userId, "id, name, status");

  if (!profile) throw new Error(`Profile not found after creation for ${email}`);
  return profile;
};

export const processGivebutterTicket = async (
  deps: ProcessorDeps,
  payload: GivebutterTicketPayload,
  rawPayload: string,
  existingLogId?: string,
): Promise<ProcessorResult> => {
  const { admin, logInfo } = deps;

  const parsedPayload = parseGivebutterRawPayload(rawPayload);
  const givebutterActivityId = getGivebutterActivityId(parsedPayload);
  const logId = await beginGivebutterWebhookLog(admin, {
    existingLogId,
    eventType: payload.event,
    parsedPayload,
    givebutterActivityId,
  });

  try {
    const { data: existingPayment, error: existingPaymentError } = await admin
      .from("payments")
      .select("id, user_id")
      .eq("givebutter_transaction_id", payload.data.transaction_id)
      .maybeSingle();

    if (existingPaymentError) {
      throw new Error(
        `Failed to look up payment for transaction ${payload.data.transaction_id}: ${existingPaymentError.message}`,
      );
    }

    // The attendee is whoever the ticket's email resolves to — this can legitimately
    // differ from the payer (e.g. someone buying a ticket for a friend), so ticket
    // email is always the primary lookup.
    const { data: attendeeByEmail, error: attendeeError } = await admin
      .from("profiles")
      .select("id, name, status")
      .eq("email", payload.data.email.toLowerCase())
      .maybeSingle();

    if (attendeeError) {
      throw new Error(`Failed to look up attendee profile: ${attendeeError.message}`);
    }

    let attendee: AttendeeProfile | null = attendeeByEmail;

    if (!attendee && existingPayment?.user_id) {
      // No profile under the ticket email, but the transaction.succeeded webhook
      // already attributed this payment to a profile — trust that over creating a
      // new member. Givebutter tickets can carry a different email than the donor
      // account that actually paid (e.g. a work address entered only on the ticket
      // registration form); blindly creating a profile here duplicates that person,
      // and any dues line later claimed onto the duplicate goes orphaned the moment
      // it's cleaned up (WAFW-436).
      const { data: payerProfile, error: payerProfileError } = await admin
        .from("profiles")
        .select("id, name, status")
        .eq("id", existingPayment.user_id)
        .maybeSingle();
      if (payerProfileError) {
        throw new Error(`Failed to look up payer profile: ${payerProfileError.message}`);
      }
      attendee = payerProfile;
    }

    if (!attendee) {
      attendee = await createMemberFromTicket(deps, payload);
    }

    let payment: { id: string; user_id: string | null } | null = existingPayment;

    if (!payment) {
      const { data: inserted, error: insertError } = await admin
        .from("payments")
        .insert({
          user_id: attendee.id,
          givebutter_transaction_id: payload.data.transaction_id,
          amount: 0,
          payment_method: "pending",
          payment_status: "pending",
          payment_date: payload.data.created_at,
        })
        .select("id, user_id")
        .single();

      if (insertError) {
        if (insertError.code === "23505") {
          const { data: racedPayment, error: racedLookupError } = await admin
            .from("payments")
            .select("id, user_id")
            .eq("givebutter_transaction_id", payload.data.transaction_id)
            .single();
          if (racedLookupError || !racedPayment) {
            throw new Error(`Failed to resolve payment for transaction: ${payload.data.transaction_id}`);
          }
          payment = racedPayment;
        } else {
          throw new Error(
            `Failed to insert payment for transaction ${payload.data.transaction_id}: ${insertError.message}`,
          );
        }
      } else {
        payment = inserted;
      }
    }

    if (!payment) {
      throw new Error(`Failed to find or create payment for transaction: ${payload.data.transaction_id}`);
    }

    const category = categorizeGivebutterLineItem(payload.data.title);
    const duesType = determineGivebutterDuesType(payload.data.title);
    const currentYear = new Date().getFullYear();

    const { data: existingByTicket } = await admin
      .from("dues_payments")
      .select("id")
      .eq("givebutter_ticket_id", payload.data.id)
      .limit(1);

    if (existingByTicket && existingByTicket.length > 0) {
      logInfo(`Dues payment already recorded for ticket ${payload.data.id}`, {
        action: "processGivebutterTicket",
      });
      const { error: updateError } = await admin
        .from("dues_payments")
        .update({ user_id: attendee.id })
        .eq("id", existingByTicket[0].id);
      if (updateError) throw new Error(`Failed to update dues_payment attendee: ${updateError.message}`);
    } else {
      const payerUserId = payment.user_id !== attendee.id ? payment.user_id : null;

      const { data: claimed, error: claimError } = await admin
        .from("dues_payments")
        .update({
          user_id: attendee.id,
          paid_by_user_id: payerUserId,
          givebutter_ticket_id: payload.data.id,
          quantity: 1,
          total: payload.data.price,
        })
        .eq("payment_id", payment.id)
        .eq("description", payload.data.title)
        .is("givebutter_ticket_id", null)
        .select("id");

      if (claimError) throw new Error(`Failed to claim unlinked dues_payment: ${claimError.message}`);

      if (claimed && claimed.length > 0) {
        logInfo(`Claimed unlinked dues_payment for ticket ${payload.data.id}`, {
          action: "processGivebutterTicket",
        });
      } else {
        const { error: insertError } = await admin.from("dues_payments").insert({
          payment_id: payment.id,
          user_id: attendee.id,
          paid_by_user_id: payerUserId,
          description: payload.data.title,
          item_type: "ticket",
          price: payload.data.price,
          discount: 0,
          total: payload.data.price,
          quantity: 1,
          category,
          givebutter_ticket_id: payload.data.id,
          dues_type: duesType,
          year: currentYear,
        });
        if (insertError) throw new Error(`Failed to insert dues_payment: ${insertError.message}`);
      }
    }

    await activateIfPaid(admin, attendee.id, new Date().getFullYear());

    if (logId) {
      await admin
        .from("webhook_logs")
        .update({ processing_status: "processed", processed_at: new Date().toISOString() })
        .eq("id", logId);
    }

    track(attendee.id, EVENTS.TICKET_CREATED, {
      ticketId: payload.data.id,
      title: payload.data.title,
    });

    return { success: true, userId: attendee.id, category };
  } catch (error) {
    if (logId) {
      await admin
        .from("webhook_logs")
        .update({
          processing_status: "failed",
          error_message: error instanceof Error ? error.message : "Unknown error",
          processed_at: new Date().toISOString(),
        })
        .eq("id", logId);
    }

    throw error;
  }
};
