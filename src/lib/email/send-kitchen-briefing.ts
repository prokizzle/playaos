import { generateKitchenBriefing } from "@/lib/ai";
import { logInfo } from "@/lib/errors/logger";
import { getEmailSendProps } from "@/lib/storyblok/email-content";
import { createClient } from "@/lib/supabase/server";

import { sendEmail } from "./client";
import { KitchenBriefingEmail } from "./templates/kitchen-briefing";

/**
 * Generate and send today's kitchen prep briefing to the kitchen lead.
 * Called by the /api/cron/kitchen-briefing route at 4 AM.
 */
export async function sendKitchenBriefing() {
  const supabase = await createClient();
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
      total_present: headcountData?.total_present ?? 0,
      vegans: headcountData?.vegans ?? 0,
      vegetarians: headcountData?.vegetarians ?? 0,
      gluten_free: headcountData?.gluten_free ?? 0,
      dairy_free: headcountData?.dairy_free ?? 0,
      nut_allergies: headcountData?.nut_allergies ?? 0,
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
    });

    return { sent: result.success, to: kitchenLeadEmail };
  }

  // Fallback: send to all admins
  const { data: admins } = await supabase
    .from("profiles")
    .select("id, email")
    .in("role", ["admin", "super_admin"])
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
    });

    if (result.success) sent++;
  }

  return { sent: sent > 0, count: sent };
}
