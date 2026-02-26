"use server";

import { invalidate } from "@/lib/cache";
import { assertValidAttendanceResponse } from "@/lib/contracts";
import { withErrorHandling } from "@/lib/errors/handler";
import { requireAuth } from "@/lib/errors/helpers";
import type { AttendanceResponse } from "@/lib/queries/camp-years";
import { createClient } from "@/lib/supabase/server";

export interface RequiredProfileFields {
  first_name: string;
  last_name: string;
  phone: string;
  emergency_contact_name: string;
  emergency_contact_phone: string;
  dietary_restrictions: string[];
  tshirt_size: string;
  transport_mode: string;
}

export async function updateRequiredFields(data: RequiredProfileFields) {
  return withErrorHandling(
    async () => {
      const user = await requireAuth();
      const supabase = await createClient();
      const currentYear = new Date().getFullYear();

      // Profile fields and year-scoped fields are written in parallel
      const [profileResult, campYearResult] = await Promise.all([
        supabase
          .from("profiles")
          .update({
            first_name: data.first_name,
            last_name: data.last_name,
            phone: data.phone,
            emergency_contact_name: data.emergency_contact_name,
            emergency_contact_phone: data.emergency_contact_phone,
            dietary_restrictions: data.dietary_restrictions,
            tshirt_size: data.tshirt_size,
          } as never)
          .eq("id", user.id),
        supabase
          .from("member_camp_years")
          .upsert({ user_id: user.id, year: currentYear, transport_mode: data.transport_mode } as never, {
            onConflict: "user_id,year",
          }),
      ]);

      if (profileResult.error) throw profileResult.error;
      if (campYearResult.error) throw campYearResult.error;

      invalidate.memberProfile();
    },
    { action: "updateRequiredFields" },
  );
}

export async function setAttendanceResponse(response: AttendanceResponse) {
  return withErrorHandling(
    async () => {
      assertValidAttendanceResponse(response);
      const user = await requireAuth();
      const supabase = await createClient();
      const currentYear = new Date().getFullYear();

      const { error } = await supabase
        .from("member_camp_years")
        .upsert({ user_id: user.id, year: currentYear, attendance_response: response } as never, {
          onConflict: "user_id,year",
        });

      if (error) throw error;

      invalidate.memberProfile();
    },
    { action: "setAttendanceResponse" },
  );
}
