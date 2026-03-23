"use client";

import { Suspense } from "react";

import { useSearchParams } from "next/navigation";

import { GivebutterWidget } from "@/components/payments/givebutter-widget";

function CheckoutEmbed() {
  const params = useSearchParams();
  const widgetId = params.get("widget");

  if (!widgetId) {
    return <div className="p-6 text-center text-base-content/50">Missing widget parameter.</div>;
  }

  return (
    <div className="min-h-dvh">
      <GivebutterWidget widgetId={widgetId} />
    </div>
  );
}

export default function CheckoutEmbedPage() {
  return (
    <Suspense>
      <CheckoutEmbed />
    </Suspense>
  );
}
