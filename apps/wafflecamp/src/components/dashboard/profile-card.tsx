import { MemberProfileSummary } from "@playaos/ui-kit";

import { Avatar } from "@/components/ui/avatar";

interface ProfileCardProps {
  name: string | null;
  firstName: string;
  playaName?: string | null;
  homeCity?: string | null;
  bio?: string | null;
  yearsAttended?: number[] | null;
  photoUrl?: string | null;
  gravatarUrl?: string | null;
}

export function ProfileCard({
  name,
  firstName,
  playaName,
  homeCity,
  bio,
  yearsAttended,
  photoUrl,
  gravatarUrl,
}: ProfileCardProps) {
  return (
    <MemberProfileSummary
      profile={{ name, firstName, playaName: playaName ?? null, homeCity: homeCity ?? null, bio: bio ?? null }}
      yearsAttended={yearsAttended ?? []}
      href="/member/profile"
      avatar={<Avatar name={playaName || firstName} photoUrl={photoUrl} gravatarUrl={gravatarUrl} size="md" />}
      copy={{ emptyAttendance: "No burns yet" }}
    />
  );
}
