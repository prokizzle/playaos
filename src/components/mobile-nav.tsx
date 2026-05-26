"use client";

import { useState } from "react";

import Link from "next/link";

import { Button } from "@playaos/ui-kit";
import { LayoutDashboard, Menu, Settings, Shield, User, X } from "lucide-react";

interface MobileNavProps {
  profileName: string;
  isSuperAdmin?: boolean;
  isAdmin?: boolean;
  signOutSlot?: React.ReactNode;
  navType: "admin" | "member";
  children: React.ReactNode;
}

export function MobileNav({
  profileName,
  isSuperAdmin = false,
  isAdmin = false,
  signOutSlot,
  navType,
  children,
}: MobileNavProps) {
  const [open, setOpen] = useState(false);

  return (
    <>
      {/* Mobile Header */}
      <header className="sticky top-0 z-50 flex items-center justify-between border-b bg-base-100 p-4 md:hidden">
        <div className="flex items-center gap-2">
          <div className="drawer">
            <input
              id="mobile-drawer"
              type="checkbox"
              className="drawer-toggle"
              checked={open}
              onChange={(e) => setOpen(e.target.checked)}
            />
            <div className="drawer-content">
              <label htmlFor="mobile-drawer" className="btn btn-ghost btn-square">
                <Menu className="h-5 w-5" />
                <span className="sr-only">Toggle menu</span>
              </label>
            </div>
            <div className="drawer-side z-50">
              <label htmlFor="mobile-drawer" aria-label="close sidebar" className="drawer-overlay" />
              <div className="min-h-full w-72 bg-base-100 p-0">
                <div className="flex items-center justify-between border-b p-4">
                  <div>
                    <h2 className="font-semibold">Camp</h2>
                    <div className="flex items-center gap-2 text-base-content/60 text-sm">
                      {profileName}
                      {isSuperAdmin && (
                        <span className="badge badge-secondary text-xs">
                          <Shield className="mr-1 h-3 w-3" />
                          Super
                        </span>
                      )}
                    </div>
                  </div>
                  <Button variant="ghost" size="sm" className="btn-square" onClick={() => setOpen(false)}>
                    <X className="h-4 w-4" />
                  </Button>
                </div>
                <nav
                  className="p-4"
                  onClick={() => setOpen(false)}
                  onKeyDown={(e) => {
                    if (e.key === "Enter" || e.key === " ") {
                      setOpen(false);
                    }
                  }}
                >
                  {/* Navigation links passed as children */}
                  {children}

                  {/* View switch buttons */}
                  <div className="mt-4 space-y-2 border-t pt-4">
                    {navType === "admin" && (
                      <>
                        {isSuperAdmin && (
                          <Button asChild variant="ghost" className="w-full justify-start">
                            <Link href="/admin/settings">
                              <Settings className="mr-2 h-4 w-4" />
                              Advanced Settings
                            </Link>
                          </Button>
                        )}
                        <Button asChild variant="outline" className="w-full">
                          <Link href="/member/dashboard">
                            <User className="mr-2 h-4 w-4" />
                            Member View
                          </Link>
                        </Button>
                      </>
                    )}
                    {navType === "member" && isAdmin && (
                      <Button asChild variant="outline" className="w-full">
                        <Link href="/admin/dashboard">
                          <LayoutDashboard className="mr-2 h-4 w-4" />
                          Admin Panel
                        </Link>
                      </Button>
                    )}
                  </div>

                  {signOutSlot && <div className="mt-4 border-t pt-4">{signOutSlot}</div>}
                </nav>
              </div>
            </div>
          </div>
          <span className="font-bold">Camp</span>
        </div>
        {isSuperAdmin && (
          <span className="badge badge-secondary text-xs">
            <Shield className="mr-1 h-3 w-3" />
            Super
          </span>
        )}
      </header>
    </>
  );
}
