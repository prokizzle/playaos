"use server";

import { createClient } from "@/lib/supabase/server";

export async function logChatAccess(userId: string, chatGroupId: string) {
  const supabase = await createClient();

  await supabase.from("chat_group_access_logs").insert({
    user_id: userId,
    chat_group_id: chatGroupId,
  });
}
