"use client";

import { useState } from "react";

import { useForm } from "@tanstack/react-form";

import { ArrivalDepartureSection } from "./components/arrival-departure-section";
import { AttendanceSection } from "./components/attendance-section";
import { BasicInfoSection } from "./components/basic-info-section";
import { BikeRentalSection } from "./components/bike-rental-section";
import { ContainerShippingSection } from "./components/container-shipping-section";
import { DietaryRestrictionsSection } from "./components/dietary-restrictions-section";
import { DirectoryPreviewDialog } from "./components/directory-preview-dialog";
import { EventDatesPlaceholder } from "./components/event-dates-placeholder";
import { PreferencesSection } from "./components/preferences-section";
import { ProfileFormSubmitBar } from "./components/profile-form-submit-bar";
import { SocialMediaSection } from "./components/social-media-section";
import { buildProfileFormState } from "./profile-form.helpers";
import type { ProfileFormProps } from "./types/profile-form-props";

export type { EventDateRange } from "./components/arrival-departure-section";

export function ProfileForm({
  member,
  initialReferrer,
  gravatarUrl = null,
  onSave,
  eventDates,
}: ProfileFormProps): React.ReactElement {
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [isSubmitting, setIsSubmitting] = useState(false);

  const form = useForm({
    defaultValues: buildProfileFormState(member),
    onSubmit: async ({ value }) => {
      setIsSubmitting(true);
      setError(null);
      setSuccess(false);

      try {
        const result = await onSave(value);

        if (!result.success) {
          setError(result.error);
        } else {
          setSuccess(true);
        }
      } catch (caughtError: unknown) {
        setError(caughtError instanceof Error ? caughtError.message : "Failed to save profile");
      } finally {
        setIsSubmitting(false);
      }
    },
  });

  return (
    <div className="space-y-6">
      <DirectoryPreviewDialog form={form} member={member} gravatarUrl={gravatarUrl} />

      <form
        onSubmit={(event) => {
          event.preventDefault();
          event.stopPropagation();
          form.handleSubmit();
        }}
        className="space-y-6"
      >
        <BasicInfoSection form={form} member={member} initialReferrer={initialReferrer} />
        <AttendanceSection form={form} />
        {eventDates ? <ArrivalDepartureSection form={form} eventDates={eventDates} /> : <EventDatesPlaceholder />}
        <ContainerShippingSection form={form} />
        <BikeRentalSection form={form} />
        <DietaryRestrictionsSection form={form} />
        <PreferencesSection form={form} />
        <SocialMediaSection form={form} />
        <ProfileFormSubmitBar error={error} success={success} isSubmitting={isSubmitting} />
      </form>
    </div>
  );
}
