"use client";

import { useRef, useState } from "react";

import { useRouter } from "next/navigation";

import { Camera } from "lucide-react";

import { AvatarEditorModal } from "@/components/member/avatar-editor-modal";
import { setClientCookie } from "@/lib/cookie.client";
import type { Result } from "@/lib/errors/result";

export interface PhotoGateStepActions {
  uploadPhoto: (formData: FormData) => Promise<Result<{ url: string }>>;
}

interface PhotoGateStepProps {
  actions: PhotoGateStepActions;
}

export function PhotoGateStep({ actions }: PhotoGateStepProps) {
  const router = useRouter();
  const [pendingFile, setPendingFile] = useState<File | null>(null);
  const [modalOpen, setModalOpen] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  function handleFileSelect(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = "";
    setPendingFile(file);
    setModalOpen(true);
  }

  function handleSkip() {
    setClientCookie("photo_gate_skipped", "1", 1);
    router.refresh();
  }

  function handleSave(_url: string) {
    setModalOpen(false);
    setPendingFile(null);
    router.refresh();
  }

  return (
    <div className="card border border-primary/20 bg-primary/5 shadow-sm">
      <div className="card-body gap-3">
        <h2 className="card-title text-base">📸 Add Your Headshot</h2>
        <p className="text-base-content/70 text-sm">
          We need a headshot (shoulders and above) for the camp directory — these may be printed and displayed in the
          lounge at camp. A playa photo is encouraged!
        </p>
        <ul className="list-inside list-disc space-y-1 text-base-content/60 text-sm">
          <li>Shoulders and above</li>
          <li>Sunglasses are fine</li>
          <li>First-timer? A fun or favourite photo works great</li>
        </ul>

        <input ref={inputRef} type="file" accept="image/*" onChange={handleFileSelect} className="hidden" />

        <div className="card-actions items-center gap-4 pt-1">
          <button type="button" className="btn btn-primary btn-sm gap-1" onClick={() => inputRef.current?.click()}>
            <Camera className="h-4 w-4" />
            Upload Photo
          </button>
          <button type="button" className="link text-base-content/50 text-sm" onClick={handleSkip}>
            Upload later
          </button>
        </div>
      </div>

      <AvatarEditorModal
        open={modalOpen}
        onClose={() => {
          setModalOpen(false);
          setPendingFile(null);
        }}
        onSave={handleSave}
        initialImage={pendingFile ?? undefined}
        actions={actions}
      />
    </div>
  );
}
