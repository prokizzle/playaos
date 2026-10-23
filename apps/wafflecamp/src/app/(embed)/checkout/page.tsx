import { Suspense } from "react";

import { globalBackend } from "@/lib/playaos/flag";

import { CheckoutEmbed } from "./checkout-embed";

export default function CheckoutEmbedPage() {
  return (
    <Suspense>
      <CheckoutEmbed backend={globalBackend()} />
    </Suspense>
  );
}
