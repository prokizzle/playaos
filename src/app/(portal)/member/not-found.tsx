import Image from "next/image";
import Link from "next/link";

import { Home, Search, User, Users } from "lucide-react";

import { getLogoProps } from "@/lib/sanity/site-settings";

export default async function MemberNotFound() {
  const logo = await getLogoProps();
  return (
    <div className="flex flex-1 flex-col items-center justify-center p-4 text-center">
      <div className="max-w-md space-y-8">
        <div className="space-y-4">
          <div className="flex justify-center">
            <Image
              src={logo.src}
              alt={logo.alt}
              width={1200}
              height={1200}
              className="fade-in zoom-in-50 h-48 w-48 animate-in object-contain drop-shadow-2xl duration-700 sm:h-64 sm:w-64"
            />
          </div>
          <h1 className="font-bold text-5xl">404</h1>
          <h2 className="font-semibold text-2xl uppercase tracking-widest">Lost in the Dust?</h2>
          <p className="text-base-content/60">
            We couldn&apos;t find the page you&apos;re looking for. Maybe it was blown away by a dust storm.
          </p>
        </div>

        <div className="rounded-box bg-base-100 p-2 shadow-xl">
          <form action="/member/directory" method="GET" className="relative">
            <input
              name="q"
              type="text"
              placeholder="Search campers..."
              className="input input-ghost w-full pr-12 focus:bg-transparent"
            />
            <button type="submit" className="btn btn-primary btn-sm absolute top-1 right-1 h-9 w-9 p-0">
              <Search className="h-4 w-4" />
            </button>
          </form>
        </div>

        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <Link href="/member/dashboard" className="btn btn-outline gap-2">
            <Home className="h-4 w-4" />
            Dashboard
          </Link>
          <Link href="/member/directory" className="btn btn-outline gap-2">
            <Users className="h-4 w-4" />
            Directory
          </Link>
          <Link href="/member/profile" className="btn btn-outline gap-2">
            <User className="h-4 w-4" />
            Profile
          </Link>
        </div>

        <div className="text-base-content/40 text-xs italic">
          &ldquo;The Playa provides... just not this page.&rdquo;
        </div>
      </div>
    </div>
  );
}
