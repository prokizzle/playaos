"use client";

import { useMemo } from "react";

import { MemberAvatarEditor } from "@playaos/ui-kit";

import { avatarUploadActions, renderWafflecampAvatarCropper, type WafflecampAvatarActions } from "./avatar-cropper";

interface AvatarEditorModalProps {
  open: boolean;
  onClose: () => void;
  onSave: (url: string) => void;
  initialImage?: File | string | null;
  subjectKey?: string;
  actions: WafflecampAvatarActions;
}

export function AvatarEditorModal({ initialImage, actions, ...props }: AvatarEditorModalProps) {
  const uploads = useMemo(() => avatarUploadActions({ uploadPhoto: actions.uploadPhoto }), [actions.uploadPhoto]);
  return (
    <MemberAvatarEditor
      {...props}
      image={initialImage}
      actions={uploads}
      renderCropper={renderWafflecampAvatarCropper}
    />
  );
}
