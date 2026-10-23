"use client";

import { useSearchParams } from "next/navigation";

import { GivebutterWidget } from "@/components/payments/givebutter-widget";
import type { PlayaosBackend } from "@/lib/playaos/flag";

interface CheckoutEmbedProps {
  /** Server-resolved `globalBackend()`, forwarded to {@link GivebutterWidget}. */
  backend: PlayaosBackend;
}

export function CheckoutEmbed({ backend }: CheckoutEmbedProps) {
  const params = useSearchParams();
  const widgetId = params.get("widget");

  if (!widgetId) {
    return <div className="p-6 text-center text-gray-500">Missing widget parameter.</div>;
  }

  return (
    <div className="min-h-dvh">
      <GivebutterWidget widgetId={widgetId} backend={backend} />
    </div>
  );
}
