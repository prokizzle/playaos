"use client";

import { Suspense, useState } from "react";

import Image from "next/image";
import { useRouter, useSearchParams } from "next/navigation";

import { EmbedSignDocument } from "@documenso/embed-react";

const ALLOWED_DOCUMENSO_HOST = process.env.NEXT_PUBLIC_DOCUMENSO_HOST;

function SignEmbedInner({ logoSrc }: { logoSrc?: string }) {
  const params = useSearchParams();
  const router = useRouter();
  const token = params.get("token");
  const host = params.get("host");
  const [error, setError] = useState<string | null>(null);

  if (!token || !host) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="text-center">
          <p className="text-base-content/60">Missing signing parameters. Please use the link provided to you.</p>
        </div>
      </div>
    );
  }

  if (ALLOWED_DOCUMENSO_HOST && !host.startsWith(ALLOWED_DOCUMENSO_HOST)) {
    return (
      <div className="flex min-h-dvh items-center justify-center p-6">
        <div className="text-center">
          <p className="text-base-content/60">Invalid signing link. Please use the link provided to you.</p>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="flex min-h-dvh flex-col items-center justify-center gap-4 p-6">
        <div className="rounded-lg bg-error/10 p-4 text-center text-error text-sm">{error}</div>
        <button type="button" className="btn btn-outline btn-sm" onClick={() => setError(null)}>
          Try Again
        </button>
      </div>
    );
  }

  return (
    <div className="flex min-h-dvh flex-col">
      <header className="flex items-center gap-2 border-base-300 border-b px-4 py-2">
        <Image src={logoSrc ?? "/logo-nav.png"} alt="Camp logo" width={28} height={28} className="rounded" />
        <span className="font-medium text-sm">Camp</span>
      </header>
      <div className="flex-1">
        <EmbedSignDocument
          className="h-full w-full"
          host={host}
          token={token}
          onDocumentCompleted={() => router.push("/embed/sign/complete")}
          onDocumentError={(err: string) => setError(err)}
        />
      </div>
    </div>
  );
}

export function SignEmbedClient({ logoSrc }: { logoSrc?: string }) {
  return (
    <Suspense
      fallback={
        <div className="flex min-h-dvh items-center justify-center p-6">
          <div className="text-base-content/60 text-sm">Loading signing experience…</div>
        </div>
      }
    >
      <SignEmbedInner logoSrc={logoSrc} />
    </Suspense>
  );
}
