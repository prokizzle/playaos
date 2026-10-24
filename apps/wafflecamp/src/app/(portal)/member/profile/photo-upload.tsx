"use client";

import { useMemo } from "react";

import Image from "next/image";

import { MemberPhotoUpload } from "@playaos/ui-kit";

import {
  avatarUploadActions,
  renderWafflecampAvatarCropper,
  type WafflecampAvatarActions,
} from "@/components/member/avatar-cropper";

export type PhotoUploadActions = WafflecampAvatarActions;
interface PhotoUploadProps {
  currentPhotoUrl?: string | null;
  gravatarUrl?: string | null;
  name: string | null;
  subjectKey?: string;
  actions: PhotoUploadActions;
}

export function PhotoUpload({ actions, ...props }: PhotoUploadProps) {
  const uploads = useMemo(() => avatarUploadActions({ uploadPhoto: actions.uploadPhoto }), [actions.uploadPhoto]);
  return (
    <MemberPhotoUpload
      {...props}
      actions={uploads}
      renderCropper={renderWafflecampAvatarCropper}
      renderImage={(url, name, onError) => (
        <Image src={url} alt={name} onError={onError} fill className="rounded-full object-cover" />
      )}
      copy={{
        help: (
          <>
            Playa photo preferred
            <br />
            Used in camp directory
          </>
        ),
      }}
    />
  );
}
