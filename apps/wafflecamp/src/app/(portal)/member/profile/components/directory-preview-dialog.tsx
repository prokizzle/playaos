"use client";

import { useRef } from "react";

import { useSelector } from "@tanstack/react-store";
import { Eye, X } from "lucide-react";

import { DirectoryProfileCard } from "@/components/member/directory-profile-card";

import type { Profile, ProfileFormInstance } from "../profile.types";
import { deriveDirectoryDisplayName } from "./profile-form.selectors";

interface DirectoryPreviewDialogProps {
  form: ProfileFormInstance;
  member: Profile;
  gravatarUrl: string | null;
}

export function DirectoryPreviewDialog({ form, member, gravatarUrl }: DirectoryPreviewDialogProps): React.ReactElement {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const watchedValues = useSelector(form.store, (state) => state.values);

  return (
    <>
      <button type="button" className="btn btn-outline btn-sm gap-2" onClick={() => dialogRef.current?.showModal()}>
        <Eye className="h-4 w-4" />
        Preview Directory Profile
      </button>

      <dialog ref={dialogRef} className="modal">
        <div className="modal-box max-w-lg">
          <div className="mb-4 flex items-center justify-between">
            <h3 className="font-bold text-lg">Directory Preview</h3>
            <form method="dialog">
              <button type="submit" className="btn btn-circle btn-ghost btn-sm">
                <X className="h-4 w-4" />
              </button>
            </form>
          </div>
          <p className="mb-4 text-base-content/60 text-sm">
            This is how your profile appears to other campmates in the directory.
          </p>
          <DirectoryProfileCard
            name={deriveDirectoryDisplayName(
              watchedValues.first_name || "",
              watchedValues.last_name || "",
              watchedValues.directory_name_display || "name",
              watchedValues.playa_name,
            )}
            profilePhotoPath={member.profile_photo_path}
            gravatarUrl={gravatarUrl}
            bio={watchedValues.bio ?? null}
            homeCity={watchedValues.home_city ?? null}
            teamName={null}
            role={member.role}
            is747Alumni={member.is_747_alumni}
            isAttendingThisYear={watchedValues.attendance_response === "attending"}
            yearJoined={member.year_joined}
            yearsAttended={(member.years_attended as number[] | null) ?? null}
            arrivalDate={watchedValues.arrival_date ?? null}
            departureDate={watchedValues.departure_date ?? null}
            socialMedia={watchedValues.social_media ?? null}
            showSocialsInDirectory={watchedValues.show_socials_in_directory ?? null}
            isPreview
          />
        </div>
        <form method="dialog" className="modal-backdrop">
          <button type="submit">close</button>
        </form>
      </dialog>
    </>
  );
}
