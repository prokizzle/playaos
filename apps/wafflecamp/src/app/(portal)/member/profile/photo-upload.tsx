"use client";

import { useMemo } from "react";

import Image from "next/image";

import { MemberPhotoUpload } from "@playaos/ui-kit";

import {
  avatarUploadActions,
  renderWafflecampAvatarCropper,
  type WafflecampAvatarActions,
} from "@/components/member/avatar-cropper";
import type { Result } from "@/lib/errors/result";

export type PhotoUploadActions = WafflecampAvatarActions & {
  loadOriginalPhoto?: () => Promise<Result<{ url: string; fileName: string }>>;
};
interface PhotoUploadProps {
  currentPhotoUrl?: string | null;
  gravatarUrl?: string | null;
  name: string | null;
  subjectKey?: string;
  actions: PhotoUploadActions;
}

export function PhotoUpload({ actions, ...props }: PhotoUploadProps) {
  const uploads = useMemo(() => avatarUploadActions({ uploadPhoto: actions.uploadPhoto }), [actions.uploadPhoto]);
  const loadOriginalPhoto = useMemo(() => {
    const load = actions.loadOriginalPhoto;
    if (!load) return undefined;
    return async () => {
      let result: Result<{ url: string; fileName: string }>;
      try {
        result = await load();
      } catch {
        throw new Error("Unable to load the original photo. Please try again.");
      }
      if (!result.success) throw new Error(result.error);
      return result.data.url;
    };
  }, [actions.loadOriginalPhoto]);
  return (
    <MemberPhotoUpload
      {...props}
      actions={uploads}
      loadOriginalPhoto={loadOriginalPhoto}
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
