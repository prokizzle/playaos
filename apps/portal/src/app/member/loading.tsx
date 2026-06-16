import Image from "next/image";

export default function MemberLoading() {
  return (
    <div className="flex min-h-[80vh] flex-col items-center justify-center gap-6">
      <div className="relative h-28 w-28">
        <div className="absolute inset-0 animate-spin rounded-full border-4 border-base-content/10 border-t-primary" />
        <div className="absolute inset-2 overflow-hidden rounded-full">
          <Image src="/icon-512.png" alt="" fill sizes="96px" className="object-cover" priority />
        </div>
      </div>
      <p className="text-base-content/50 text-sm">Please wait while the playa provides…</p>
    </div>
  );
}
