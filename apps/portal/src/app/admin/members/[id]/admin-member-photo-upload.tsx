"use client";

import { useLayoutEffect, useMemo, useRef, useState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Avatar } from "@playa-os/portal-ui/ui/avatar";
import { Button } from "@playaos/ui-kit";

export interface AdminMemberPhotoUploadProps {
  memberId: string;
  currentPhotoUrl?: string | null;
  gravatarUrl?: string | null;
  name: string | null;
  actions: {
    createUpload: (contentType: string) => Promise<Result<{ uploadUrl: string; key: string }>>;
    savePhoto: (key: string) => Promise<Result<{ url: string }>>;
  };
}

export function AdminMemberPhotoUpload(props: AdminMemberPhotoUploadProps) {
  return <MemberPhotoOwner key={props.memberId} {...props} />;
}

function MemberPhotoOwner(props: AdminMemberPhotoUploadProps) {
  const source = useMemo(() => ({ url: props.currentPhotoUrl }), [props.currentPhotoUrl]);
  const current = useRef({ source, url: props.currentPhotoUrl });
  const active = useRef(false);
  const latestAttempt = useRef<object | null>(null);
  const [receipt, setReceipt] = useState<{ url: string; source: object } | null>(null);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);
  useLayoutEffect(() => {
    current.current = { source, url: props.currentPhotoUrl };
    setReceipt((previous) =>
      previous && previous.source !== source && previous.url !== props.currentPhotoUrl ? null : previous,
    );
  }, [source, props.currentPhotoUrl]);
  function onStart() {
    const ticket = {};
    latestAttempt.current = ticket;
    setReceipt(null);
    return ticket;
  }
  function onSaved(url: string, ticket: object) {
    if (!active.current || latestAttempt.current !== ticket) return;
    if (current.current.source !== source && current.current.url !== url) return;
    setReceipt({ url, source: current.current.source });
  }
  const acknowledged = receipt && (receipt.source === source || receipt.url === props.currentPhotoUrl);
  return (
    <>
      <MemberPhotoSession
        key={JSON.stringify(props.currentPhotoUrl ?? null)}
        {...props}
        onStart={onStart}
        onSaved={onSaved}
      />
      {acknowledged && <p role="status">Photo saved.</p>}
    </>
  );
}

function MemberPhotoSession({
  currentPhotoUrl,
  gravatarUrl,
  name,
  actions,
  onStart,
  onSaved,
}: AdminMemberPhotoUploadProps & {
  onStart: () => object;
  onSaved: (url: string, ticket: object) => void;
}) {
  const [photoUrl, setPhotoUrl] = useState(currentPhotoUrl);
  const [file, setFile] = useState<File | null>(null);
  const [uploadedKey, setUploadedKey] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const input = useRef<HTMLInputElement>(null);
  const active = useRef(false);
  const locked = useRef(false);
  useLayoutEffect(() => {
    active.current = true;
    return () => {
      active.current = false;
    };
  }, []);

  async function upload(selected: File, existingKey: string | null = null) {
    if (locked.current || !active.current) return;
    const ticket = onStart();
    const validation = !selected.size
      ? "No file selected"
      : !["image/jpeg", "image/png", "image/webp"].includes(selected.type)
        ? "Choose a JPEG, PNG, or WebP image."
        : selected.size > 5 * 1024 * 1024
          ? "Photo must be 5 MB or smaller."
          : null;
    if (validation) {
      setFile(null);
      setUploadedKey(null);
      setError(validation);
      return;
    }
    locked.current = true;
    setPending(true);
    setError(null);
    try {
      let key = existingKey;
      if (!key) {
        const signed = await actions.createUpload(selected.type);
        if (!active.current) return;
        if (!signed.success) {
          setError(signed.error);
          return;
        }
        const response = await fetch(signed.data.uploadUrl, {
          method: "PUT",
          headers: { "Content-Type": selected.type },
          body: selected,
        });
        if (!active.current) return;
        if (!response.ok) throw new Error("Upload failed");
        key = signed.data.key;
        setUploadedKey(key);
      }
      const result = await actions.savePhoto(key);
      if (result.success) onSaved(result.data.url, ticket);
      if (!active.current) return;
      if (!result.success) {
        setError(result.error);
        return;
      }
      setPhotoUrl(result.data.url);
      setFile(null);
      setUploadedKey(null);
    } catch {
      if (active.current) setError("Unable to save the photo. Please try again.");
    } finally {
      locked.current = false;
      if (active.current) setPending(false);
    }
  }

  return (
    <section aria-label="Member photo" aria-busy={pending} className="space-y-3">
      <Avatar name={name} photoUrl={photoUrl} gravatarUrl={gravatarUrl} size="xl" />
      <input
        ref={input}
        type="file"
        aria-label="Choose member photo"
        accept="image/jpeg,image/png,image/webp"
        disabled={pending}
        className="hidden"
        onChange={(event) => {
          const selected = event.target.files?.[0];
          event.target.value = "";
          if (!selected || locked.current) return;
          setFile(selected);
          setUploadedKey(null);
          void upload(selected);
        }}
      />
      <Button
        type="button"
        variant="outline"
        size="sm"
        className="min-h-11"
        disabled={pending}
        onClick={() => input.current?.click()}
      >
        {photoUrl ? "Replace photo" : "Upload photo"}
      </Button>
      {file && <p className="break-words text-sm">Selected: {file.name}</p>}
      {pending && <p role="status">Saving photo…</p>}
      {error && <p role="alert">{error}</p>}
      {error && file && (
        <Button
          type="button"
          variant="outline"
          size="sm"
          className="min-h-11"
          disabled={pending}
          onClick={() => {
            void upload(file, uploadedKey);
          }}
        >
          {uploadedKey ? "Retry saving" : "Retry upload"}
        </Button>
      )}
    </section>
  );
}
