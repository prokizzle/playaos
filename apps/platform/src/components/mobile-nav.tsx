"use client";

import { useState } from "react";

import Link from "next/link";

import { Building2, LayoutDashboard, Menu, Settings, X } from "lucide-react";

/**
 * Mobile drawer for the platform console — mirrors the DaisyUI drawer pattern
 * from src/components/mobile-nav.tsx but trimmed for platform's three links.
 *
 * The desktop header + sidebar in layout.tsx are `hidden md:flex`, which left
 * mobile users with no way to navigate or sign out. This component is
 * `md:hidden` and slot-includes the Clerk UserButton so the sign-out path is
 * reachable on small screens.
 */
export interface PlatformMobileNavProps {
  userButtonSlot: React.ReactNode;
}

export function PlatformMobileNav({ userButtonSlot }: PlatformMobileNavProps) {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-50 flex items-center justify-between border-base-300 border-b bg-base-100 p-4 md:hidden">
      <div className="flex items-center gap-2">
        <div className="drawer">
          <input
            id="platform-mobile-drawer"
            type="checkbox"
            className="drawer-toggle"
            checked={open}
            onChange={(e) => setOpen(e.target.checked)}
          />
          <div className="drawer-content">
            {/* Native <button> (not <label>) so screen readers announce the role
                + the aria-label, and keyboard activation goes through the
                React state directly. DaisyUI's drawer CSS still opens the
                aside because the sibling <input>'s checked state is bound to
                `open` above. `btn-square` without `btn-sm` is ~48x48 — meets
                the 44x44 touch-target floor. */}
            <button
              type="button"
              className="btn btn-ghost btn-square"
              aria-label="Open navigation menu"
              aria-expanded={open}
              aria-controls="platform-mobile-drawer-panel"
              onClick={() => setOpen(true)}
            >
              <Menu className="h-5 w-5" />
            </button>
          </div>
          <div className="drawer-side z-50">
            <label htmlFor="platform-mobile-drawer" aria-label="close sidebar" className="drawer-overlay" />
            <div
              id="platform-mobile-drawer-panel"
              role="dialog"
              aria-modal="true"
              aria-labelledby="platform-mobile-drawer-title"
              className="min-h-full w-72 bg-base-100 p-0"
            >
              <div className="flex items-center justify-between border-base-300 border-b p-4">
                <h2 id="platform-mobile-drawer-title" className="font-semibold">
                  Playa OS
                </h2>
                <button
                  type="button"
                  className="btn btn-ghost btn-square"
                  aria-label="Close navigation menu"
                  onClick={() => setOpen(false)}
                >
                  <X className="h-5 w-5" />
                </button>
              </div>
              <nav className="space-y-1 p-4">
                {/* Link clicks close the drawer. UserButton is OUTSIDE this
                    auto-close container so its dropdown stays usable on
                    mobile — closing the drawer on any click inside `nav`
                    would dismiss the Clerk popover before "Sign out" could
                    be tapped (caught in PR #285 review by Copilot). */}
                <Link href="/" className="btn btn-ghost w-full justify-start" onClick={() => setOpen(false)}>
                  <LayoutDashboard className="mr-2 h-4 w-4" />
                  Dashboard
                </Link>
                <Link href="/orgs" className="btn btn-ghost w-full justify-start" onClick={() => setOpen(false)}>
                  <Building2 className="mr-2 h-4 w-4" />
                  Organizations
                </Link>
                <Link href="/settings" className="btn btn-ghost w-full justify-start" onClick={() => setOpen(false)}>
                  <Settings className="mr-2 h-4 w-4" />
                  Settings
                </Link>
              </nav>
              <div className="mt-4 flex justify-end border-base-300 border-t p-4">{userButtonSlot}</div>
            </div>
          </div>
        </div>
        <span className="font-bold">Playa OS</span>
      </div>
    </header>
  );
}
