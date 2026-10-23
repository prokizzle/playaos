"use client";

import type { ProfileFormInstance } from "../profile.types";
import { currentYear } from "../profile-form.constants";
import { getAttendanceButtonClass } from "../profile-form.utils";
import { ProfileCollapsibleSection } from "./profile-collapsible-section";

interface AttendanceSectionProps {
  form: ProfileFormInstance;
}

export function AttendanceSection({ form }: AttendanceSectionProps): React.ReactElement {
  return (
    <ProfileCollapsibleSection title="Attendance">
      <form.Field name="attendance_response">
        {({ state, handleChange }) => (
          <fieldset className="fieldset space-y-3">
            <legend className="fieldset-legend">Will you be joining Waffles &amp; House {currentYear}?</legend>
            <p className="text-base-content/60 text-sm">
              You can change this later from your profile. Any answer here still gives you full access to the portal.
            </p>
            <div className="grid gap-3 md:grid-cols-3">
              <button
                type="button"
                className={getAttendanceButtonClass(state.value, "attending")}
                onClick={() => handleChange("attending")}
              >
                <span className="font-medium">Yes, I&apos;m attending!</span>
              </button>
              <button
                type="button"
                className={getAttendanceButtonClass(state.value, "not_attending")}
                onClick={() => handleChange("not_attending")}
              >
                <span className="font-medium">Not this year</span>
              </button>
              <button
                type="button"
                className={getAttendanceButtonClass(state.value, "undecided")}
                onClick={() => handleChange("undecided")}
              >
                <span className="font-medium">I&apos;m not sure yet</span>
              </button>
            </div>
          </fieldset>
        )}
      </form.Field>
    </ProfileCollapsibleSection>
  );
}
