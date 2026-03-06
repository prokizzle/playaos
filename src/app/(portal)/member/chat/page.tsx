import { and, eq } from "drizzle-orm";
import { MessageCircle, Phone, ShieldCheck } from "lucide-react";

import { ChatGroupCard } from "@/components/member/chat-group-card";
import { PhoneVerification } from "@/components/member/phone-verification";
import { requireOrgContext } from "@/lib/auth/clerk";
import { db } from "@/lib/drizzle";
import { chatGroups, memberCampYears, phoneVerifications, profiles } from "@/lib/drizzle/schema/schema";

export default async function MemberChatPage() {
  const { profileId, orgId } = await requireOrgContext();
  const currentYear = new Date().getFullYear();

  // Get user profile with verification status
  const profile = await db.query.profiles.findFirst({
    where: and(eq(profiles.id, profileId), eq(profiles.orgId, orgId)),
    columns: { id: true, name: true, status: true, role: true },
  });

  // Get camp year data for attendance and build week status
  const campYear = await db.query.memberCampYears.findFirst({
    where: and(
      eq(memberCampYears.userId, profileId),
      eq(memberCampYears.year, currentYear),
      eq(memberCampYears.orgId, orgId),
    ),
    columns: { isBuildWeek: true, attendanceResponse: true },
  });

  const isAttending = campYear?.attendanceResponse === "attending";
  const isBuildWeek = campYear?.isBuildWeek ?? false;

  // Get phone verification status
  const phoneVerification = await db.query.phoneVerifications.findFirst({
    where: and(
      eq(phoneVerifications.userId, profileId),
      eq(phoneVerifications.orgId, orgId),
    ),
  });

  const isPhoneVerified = !!phoneVerification?.verifiedAt;

  // Get available chat groups
  const chatGroupsData = await db.query.chatGroups.findMany({
    where: and(eq(chatGroups.isActive, true), eq(chatGroups.orgId, orgId)),
    orderBy: (t, { asc }) => [asc(t.displayOrder)],
  });

  // Filter groups based on user's eligibility
  const eligibleGroups = chatGroupsData.filter((group) => {
    // Check role requirement
    if (group.roleRequired === "admin" && profile?.role !== "admin") {
      return false;
    }
    if (group.roleRequired === "member" && profile?.status !== "active") {
      return false;
    }

    // Check build crew requirement (uses is_build_week from member_camp_years)
    if (group.requiresBuildCrew && !isBuildWeek) {
      return false;
    }

    // Check attending requirement (row existence in member_camp_years)
    if (group.requiresAttending && !isAttending) {
      return false;
    }

    return true;
  });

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
                <PhoneVerification userId={profileId} existingPhone={phoneVerification?.phoneNumber} />
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Verified Badge */}
      {isPhoneVerified && (
        <div className="alert alert-success">
          <ShieldCheck className="h-5 w-5" />
          <span>Phone verified: {phoneVerification?.phoneNumber}</span>
        </div>
      )}

      {/* Chat Groups Grid */}
      {isPhoneVerified && (
        <div className="grid gap-4 md:grid-cols-2 lg:grid-cols-3">
          {eligibleGroups.map((group) => (
            <ChatGroupCard key={group.id} group={group} userId={profileId} />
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
