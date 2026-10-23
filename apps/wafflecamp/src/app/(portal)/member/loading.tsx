import Image from "next/image";

export default function MemberLoading() {
  return (
    <div className="flex min-h-[80vh] flex-col items-center justify-center gap-8 p-8">
      <div className="relative">
        <Image
          src="/images/mascots/waffles-house-building.webp"
          alt=""
          width={1024}
          height={1024}
          className="h-56 w-56 rounded-2xl object-cover shadow-2xl sm:h-72 sm:w-72"
          priority
        />
        <Image
          src="/images/mascots/disco-ball-logo.webp"
          alt=""
          width={927}
          height={888}
          className="absolute -top-6 -right-6 h-16 w-16 animate-bounce object-contain drop-shadow-lg sm:h-20 sm:w-20"
          priority
        />
      </div>
      <div className="flex flex-col items-center gap-3">
        <span className="loading loading-dots loading-lg text-primary" />
        <p className="text-base-content/50 text-sm">Loading camp...</p>
      </div>
    </div>
  );
}
