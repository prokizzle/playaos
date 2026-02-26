import Link from "next/link";

import { createServiceClient } from "@/lib/supabase/server";

import {
  deleteChatGroup,
  fetchAvailableMembersForChat,
  fetchInvitedMembers,
  inviteMembersToChatGroup,
  removeInvitation,
} from "./actions";
import { ChatGroupForm } from "./chat-group-form";
import { ChatGroupRow } from "./chat-group-row";

export default async function AdminChatPage() {
  const supabase = createServiceClient();

  // Get all chat groups
  const { data: chatGroups } = await supabase.from("chat_groups").select("*").order("display_order");

  // Get access stats per group
  const { data: accessStats } = await supabase
    .from("chat_group_access_logs")
    .select("chat_group_id")
    .gte("accessed_at", new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString());

  // Count accesses per group
  const accessCounts = new Map<string, number>();
  accessStats?.forEach((log) => {
    accessCounts.set(log.chat_group_id, (accessCounts.get(log.chat_group_id) || 0) + 1);
  });

  // Get invitation counts per group
  const { data: invitationStats } = await supabase.from("chat_group_invitations").select("chat_group_id");

  const invitationCounts = new Map<string, number>();
  invitationStats?.forEach((inv) => {
    invitationCounts.set(inv.chat_group_id, (invitationCounts.get(inv.chat_group_id) || 0) + 1);
  });

  const actions = {
    deleteChatGroup,
    inviteMembersToChatGroup,
    fetchAvailableMembersForChat,
    fetchInvitedMembers,
    removeInvitation,
  };

  const platformLabels: Record<string, string> = {
    whatsapp: "WhatsApp",
    telegram: "Telegram",
    discord: "Discord",
    signal: "Signal",
  };

  return (
    <div className="space-y-6">
      <div className="flex items-center justify-between">
        <div>
          <h1 className="font-bold text-2xl">Chat Groups</h1>
          <p className="text-base-content/60">Manage external chat platform links</p>
        </div>
        <ChatGroupForm />
      </div>

      <div className="card border bg-base-100">
        <div className="overflow-x-auto">
          <table className="table">
            <thead>
              <tr>
                <th>Group</th>
                <th>Platform</th>
                <th>Requirements</th>
                <th>Accesses (30d)</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {chatGroups?.map((group) => (
                <ChatGroupRow
                  key={group.id}
                  group={group}
                  accessCount={accessCounts.get(group.id) || 0}
                  invitationCount={invitationCounts.get(group.id) || 0}
                  platformLabel={platformLabels[group.platform] || group.platform}
                  actions={actions}
                />
              ))}
              {(!chatGroups || chatGroups.length === 0) && (
                <tr>
                  <td colSpan={6} className="py-8 text-center text-base-content/60">
                    No chat groups configured yet
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Phone Verifications Summary */}
      <div className="card border bg-base-100">
        <div className="card-body">
          <h2 className="card-title">Phone Verifications</h2>
          <Link href="/admin/chat/verifications" className="btn btn-outline btn-sm">
            View All Verifications
          </Link>
        </div>
      </div>
    </div>
  );
}
