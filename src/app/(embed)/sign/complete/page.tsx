import Image from "next/image";

export default function SignCompletePage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-6 p-6">
      <Image src="/wafflecamp.webp" alt="Waffles & House" width={64} height={64} className="rounded-lg" />
      <div className="text-center">
        <h1 className="font-bold text-2xl">Document Signed Successfully</h1>
        <p className="mt-2 text-base-content/60">You can close this window.</p>
      </div>
    </div>
  );
}
