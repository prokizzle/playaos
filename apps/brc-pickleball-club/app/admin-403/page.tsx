// app/admin-403/page.tsx
// Generic "not authorized" page for both /admin (admin role) and /member
// (member role) denials. Lives OUTSIDE the /admin/* and /member/* trees so the
// gated layouts' getSession()/getMemberSession() guards don't redirect
// signed-in-but-unauthorized users away from this page.
import type { Metadata } from "next";
import { SignOutButton } from "../admin/_components/SignOutButton";
import Link from "next/link";

export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
  },
};

export default function NotAuthorizedPage() {
  return (
    <main className="mx-auto max-w-md px-6 py-16 text-court">
      <h1 className="text-xl font-semibold">Not authorized</h1>
      <p className="mt-4 text-sm">
        Your PlayaOS account doesn&apos;t have access to this area of the BRC
        Pickleball Club org. Admin pages require an admin role; member pages
        require membership.
      </p>
      <div className="mt-6 flex gap-4">
        <SignOutButton />
        <Link className="underline" href="/">Back to home</Link>
      </div>
    </main>
  );
}
