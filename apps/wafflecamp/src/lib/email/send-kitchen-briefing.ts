import { generateKitchenBriefing } from "@/lib/ai";
import { logInfo } from "@/lib/errors/logger";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createServiceClient } from "@/lib/supabase/server";

import { sendEmail } from "./client";
import { KitchenBriefingEmail } from "./templates/kitchen-briefing";

/**
 * Generate and send today's kitchen prep briefing to the kitchen lead.
 * Called by the /api/cron/kitchen-briefing route at 4 AM.
 */
export async function sendKitchenBriefing() {
  // Service role, not the cookie client. The cron route authenticates with CRON_SECRET
  // and carries no user session, so createClient() reads as `anon` — which RLS on
  // menu_items already blocks, and which no longer sees daily_headcount either.
  const supabase = createServiceClient();
  const today = new Date().toISOString().split("T")[0];
  const year = new Date().getFullYear();

  // Get today's menu items
  const { data: menuItems } = await supabase
    .from("menu_items")
    .select("meal_type, name, description")
    .eq("year", year)
    .eq("date", today)
    .eq("is_active", true)
    .order("meal_type");

  // Get today's headcount
  const { data: headcountData } = await supabase.from("daily_headcount").select("*").eq("date_value", today).single();

  // If no menu items for today, skip sending
  if (!menuItems?.length) {
    logInfo(`No menu items for ${today}, skipping`, { action: "sendKitchenBriefing" });
    return { sent: false, reason: "no_menu" };
  }

  // Generate the AI briefing
  const briefingContent = await generateKitchenBriefing({
    date: today,
    menuItems: menuItems.map((m) => ({
      meal_type: m.meal_type,
      name: m.name,
      description: m.description,
    })),
    headcount: {
      // The dietary counts are scaled to projected_present, so the head number has to be
      // too — briefing the kitchen with the confirmed count next to projected vegan and
      // gluten-free numbers reads as a contradiction and under-plans the meal.
      projected_present: headcountData?.projected_present ?? headcountData?.total_present ?? 0,
      vegans: headcountData?.vegans ?? 0,
      vegetarians: headcountData?.vegetarians ?? 0,
      gluten_free: headcountData?.gluten_free ?? 0,
      dairy_free: headcountData?.dairy_free ?? 0,
      nut_allergies: headcountData?.nut_allergies ?? 0,
      // undefined, not 0. If the view has not been migrated yet the column is absent, and
      // "Shellfish allergies: 0" would tell the kitchen there are none to plan around —
      // a confident answer to a question we never asked. Absent means the line is omitted;
      // a real 0 from the view still prints.
      shellfish_allergies: headcountData?.shellfish_allergies ?? undefined,
      egg_allergies: headcountData?.egg_allergies ?? undefined,
      wheat_allergies: headcountData?.wheat_allergies ?? undefined,
      other_restrictions: headcountData?.other_restrictions ?? undefined,
    },
  });

  const dateFormatted = new Date(today).toLocaleDateString("en-US", {
    weekday: "long",
    month: "long",
    day: "numeric",
  });
  const { subject, baseContent, templateContent } = await getEmailSendProps(
    "kitchen_briefing",
    { date: dateFormatted },
    { defaultSubject: `Kitchen Prep Briefing - ${dateFormatted}` },
  );

  // Get kitchen lead email from env, or fall back to admins
  const kitchenLeadEmail = process.env.KITCHEN_LEAD_EMAIL;

  if (kitchenLeadEmail) {
    const result = await sendEmail({
      to: kitchenLeadEmail,
      subject,
      react: KitchenBriefingEmail({
        date: dateFormatted,
        briefingContent,
        content: templateContent,
        baseContent,
      }),
      emailType: "kitchen_briefing",
      templateVariables: { date: dateFormatted, briefingContent },
    });

    return { sent: result.success, to: kitchenLeadEmail };
  }

  // Fallback: send to all admins
  const { data: admins } = await supabase
    .from("profiles")
    .select("id, email")
    .eq("role", "admin")
    .not("email", "is", null);

  if (!admins?.length) {
    logInfo("No admins found to send briefing to", { action: "sendKitchenBriefing" });
    return { sent: false, reason: "no_recipients" };
  }

  let sent = 0;
  for (const admin of admins) {
    if (!admin.email) continue;

    const result = await sendEmail({
      to: admin.email,
      subject,
      react: KitchenBriefingEmail({
        date: dateFormatted,
        briefingContent,
        content: templateContent,
        baseContent,
      }),
      memberId: admin.id,
      emailType: "kitchen_briefing",
      templateVariables: { date: dateFormatted, briefingContent },
    });

    if (result.success) sent++;
  }

  return { sent: sent > 0, count: sent };
}
