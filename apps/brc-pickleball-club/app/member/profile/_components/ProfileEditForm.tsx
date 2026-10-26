"use client";

import { useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import type { MemberProfileDetails, MemberPreferences as Preferences } from "@playaos/api-client";
import { type AvatarCropperProps, validateMemberPhoto } from "@playaos/ui";
import { MemberProfileEditor, MemberPhotoUpload, MemberPreferences } from "@playaos/ui-kit/profile";
import { YearJoinedControl } from "./YearJoinedControl";
import ReactAvatarEditor from "react-avatar-editor";
import {
  loadMemberProfile,
  saveMemberProfile,
  loadMemberPreferences,
  saveMemberPreferences,
  createMemberPhotoUpload,
  saveMemberPhoto,
  loadMemberOriginalPhoto,
} from "../../actions";
import type { MemberProfileReply } from "@/lib/playaos/member-profile";

function unwrap<T>(result: MemberProfileReply<T>): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}
function Cropper({ image, zoom, onReady, onError }: AvatarCropperProps) {
  const editor = useRef<ReactAvatarEditor>(null);
  const container = useRef<HTMLDivElement>(null);
  const [size, setSize] = useState(240);
  useEffect(() => {
    const measure = () => setSize(Math.max(1, Math.min(240, (container.current?.clientWidth || 280) - 40)));
    measure();
    const observer = typeof ResizeObserver === "undefined" ? null : new ResizeObserver(measure);
    if (container.current) observer?.observe(container.current);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);
  useEffect(() => () => onReady(null), [onReady]);
  return (
    <div ref={container} className="flex w-full justify-center">
      <ReactAvatarEditor
        ref={editor}
        image={image}
        width={size}
        height={size}
        border={20}
        borderRadius={size / 2}
        scale={zoom}
        color={[0, 0, 0, 0.4]}
        crossOrigin="anonymous"
        onLoadFailure={onError}
        onImageReady={() =>
          onReady(
            () =>
              new Promise<Blob>((resolve, reject) => {
                try {
                  const canvas = editor.current?.getImageScaledToCanvas();
                  if (!canvas) return reject(new Error("Photo editor is not ready. Please reopen it."));
                  canvas.toBlob(
                    (blob) => (blob ? resolve(blob) : reject(new Error("The photo could not be processed."))),
                    "image/jpeg",
                    0.92,
                  );
                } catch (error) {
                  reject(error);
                }
              }),
          )
        }
      />
    </div>
  );
}
async function uploadPhoto(avatar: Blob, original?: File) {
  const avatarError = validateMemberPhoto(avatar);
  const originalError = original ? validateMemberPhoto(original, true) : null;
  if (avatarError || originalError) throw new Error(avatarError ?? originalError ?? "Invalid photo");
  async function upload(file: Blob, kind: "avatar" | "original") {
    const target = unwrap(
      await createMemberPhotoUpload({ contentType: file.type as "image/jpeg" | "image/png" | "image/webp", kind }),
    );
    const response = await fetch(target.uploadUrl, {
      method: "PUT",
      headers: { "Content-Type": file.type },
      body: file,
    });
    if (!response.ok) throw new Error("The photo upload failed. Please try again.");
    return target.key;
  }
  const key = await upload(avatar, "avatar");
  const originalKey = original ? await upload(original, "original") : undefined;
  return unwrap(await saveMemberPhoto({ key, ...(originalKey ? { originalKey } : {}) }));
}
export function ProfileEditForm({
  initialProfile,
  preferences,
  year,
  subjectKey,
}: {
  initialProfile: MemberProfileDetails;
  preferences: Preferences | null;
  year: number;
  subjectKey: string;
}) {
  const router = useRouter();
  return (
    <div className="space-y-6">
      <section className="card border border-base-300 bg-base-100">
        <div className="card-body">
          <h2 className="card-title text-base">Profile photo</h2>
          <MemberPhotoUpload
            subjectKey={subjectKey}
            currentPhotoUrl={initialProfile.profile.profilePhotoPath}
            name={initialProfile.profile.name}
            actions={{ uploadPhoto }}
            loadOriginalPhoto={async () => unwrap(await loadMemberOriginalPhoto()).url}
            renderCropper={(props) => <Cropper {...props} />}
          />
        </div>
      </section>
      <MemberProfileEditor
        key={`${subjectKey}:${year}`}
        initialProfile={initialProfile}
        year={year}
        campName="BRC Pickleball Club"
        sections={{ attendance: false, travel: false, shipping: false, bike: false, preferences: false }}
        loadProfile={async () => unwrap(await loadMemberProfile())}
        saveProfile={async (patch) => {
          unwrap(await saveMemberProfile(patch));
        }}
        onRefresh={() => router.refresh()}
      />
      <YearJoinedControl initialYear={initialProfile.profile.yearJoined} subjectKey={subjectKey} />
      {preferences ? (
        <MemberPreferences
          subjectKey={subjectKey}
          preferences={preferences}
          modules={{ adminNotifications: false }}
          onSave={async (patch) => {
            unwrap(await saveMemberPreferences({ emailMarketingOptIn: patch.emailMarketingOptIn }));
          }}
          loadPreferences={async () => unwrap(await loadMemberPreferences())}
        />
      ) : (
        <p role="status">Communication preferences are temporarily unavailable. Please reload this page.</p>
      )}
    </div>
  );
}
