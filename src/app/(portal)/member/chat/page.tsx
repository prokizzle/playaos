import { MessageCircle, Phone, ShieldCheck } from "lucide-react";

import { ChatGroupCard } from "@/components/member/chat-group-card";
import { PhoneVerification } from "@/components/member/phone-verification";
import { createClient } from "@/lib/supabase/server";

export default async function MemberChatPage() {
  const supabase = await createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    return <div>Please log in to access chat groups.</div>;
  }

  // Get user profile with verification status
  const currentYear = new Date().getFullYear();
  const { data: profile } = await supabase.from("profiles").select("id, name, status, role").eq("id", user.id).single();

	// Get camp year data for attendance and build week status
	const { data: campYear } = await supabase
	  .from("member_camp_years")
	  .select("is_build_week, attendance_response")
	  .eq("user_id", user.id)
	  .eq("year", currentYear)
	  .maybeSingle();

	const isAttending = campYear?.attendance_response === "attending";
	const isBuildWeek = campYear?.is_build_week ?? false;

  // Get phone verification status
  const { data: phoneVerification } = await supabase
    .from("phone_verifications")
    .select("*")
    .eq("user_id", user.id)
    .single();

  const isPhoneVerified = !!phoneVerification?.verified_at;

  // Get available chat groups
  const { data: chatGroups } = await supabase
    .from("chat_groups")
    .select("*")
    .eq("is_active", true)
    .order("display_order");

  // Filter groups based on user's eligibility
  const eligibleGroups =
    chatGroups?.filter((group) => {
      // Check role requirement
      if (group.role_required === "admin" && profile?.role !== "admin") {
        return false;
      }
      if (group.role_required === "member" && profile?.status !== "active") {
        return false;
      }

      // Check build crew requirement (uses is_build_week from member_camp_years)
      if (group.requires_build_crew && !isBuildWeek) {
        return false;
      }

      // Check attending requirement (row existence in member_camp_years)
      if (group.requires_attending && !isAttending) {
        return false;
      }

      return true;
    }) || [];

  return (
    <div className="space-y-6">
      <div>
        <h1 className="font-bold text-2xl">Camp Chat Groups</h1>
        <p className="text-base-content/60">Connect with fellow camp members on our chat platforms</p>
      </div>

      {/* Phone Verification Required */}
      {!isPhoneVerified && (
        <div className="card border-warning bg-warning/10">
          <div className="card-body">
            <div className="flex items-start gap-4">
              <Phone className="mt-1 h-6 w-6 text-warning" />
              <div className="flex-1">
                <h3 className="font-semibold">Phone Verification Required</h3>
                <p className="mb-4 text-base-content/60 text-sm">
                  To protect our community, please verify your phone number before accessing chat groups.
                </p>
                <PhoneVerification userId={user.id} existingPhone={phoneVerification?.phone_number} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Verified Badge */}
      {isPhoneVerified && (
        <div className="alert alert-success">
          <ShieldCheck className="h-5 w-5" />
          <span>Phone verified: {phoneVerification?.phone_number}</span>
        </div>
      )}

      {/* Chat Groups Grid */}
      {isPhoneVerified && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {eligibleGroups.map((group) => (
            <ChatGroupCard key={group.id} group={group} userId={user.id} />
          ))}

          {eligibleGroups.length === 0 && (
            <div className="col-span-full py-12 text-center text-base-content/60">
              <MessageCircle className="mx-auto mb-4 h-12 w-12 opacity-50" />
              <p>No chat groups available for your membership level.</p>
            </div>
          )}
        </div>
      )}

      {/* Help Text */}
      <div className="text-base-content/60 text-sm">
        <p>
          <strong>Note:</strong> Chat group access is based on your membership status and role. Build team chats are
          only visible to build crew members.
        </p>
      </div>
    </div>
  );
}
