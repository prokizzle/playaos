import Image from "next/image";

import { getLogoProps } from "@/lib/sanity/site-settings";

export default async function SignCompletePage() {
  const logo = await getLogoProps();
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 p-6">
      <Image src={logo.src} alt={logo.alt} width={64} height={64} className="rounded-lg" />
      <div className="text-center">
        <h1 className="font-bold text-2xl">Document Signed Successfully</h1>
        <p className="mt-2 text-base-content/60">You can close this window.</p>
      </div>
    </div>
  );
}
