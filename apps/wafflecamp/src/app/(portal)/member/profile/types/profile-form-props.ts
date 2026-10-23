import type { Result } from "@/lib/errors/result";

import type { EventDateRange } from "../components/arrival-departure-section";
import type { Profile } from "../profile.types";
import type { ProfileFormData } from "../profile-form.schema";
import type { ProfileReferrer } from "./profile-referrer";

export interface ProfileFormProps {
  member: Profile;
  initialReferrer: ProfileReferrer | null;
  gravatarUrl?: string | null;
  onSave: (data: ProfileFormData) => Promise<Result<void>>;
  eventDates: EventDateRange | null;
}
