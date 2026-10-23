"use client";

import Link from "next/link";
import { SignOutButton } from "@/app/admin/_components/SignOutButton";

export function UserMenuDropdown({ name }: { name: string }) {
  return (
    <div className="dropdown dropdown-end">
      <button tabIndex={0} className="btn btn-ghost btn-sm gap-1 font-normal">
        {name}
        <svg className="h-3 w-3 opacity-50" viewBox="0 0 12 12">
          <path d="M3 5l3 3 3-3" stroke="currentColor" strokeWidth="1.5" fill="none" />
        </svg>
      </button>
      <ul tabIndex={0} className="dropdown-content z-50 w-40 rounded-box bg-base-100 p-1 shadow">
        <li><Link href="/member/profile" className="block rounded px-3 py-2 text-sm hover:bg-base-200">Edit profile</Link></li>
        <li className="border-t border-base-300 mt-1 pt-1"><SignOutButton /></li>
      </ul>
    </div>
  );
}
