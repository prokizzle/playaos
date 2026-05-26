"use client";

import type { AnchorHTMLAttributes, MouseEvent, ReactNode } from "react";

import Link from "next/link";

export interface DrawerLinkProps extends AnchorHTMLAttributes<HTMLAnchorElement> {
  drawerInputId: string;
  href: string;
  children: ReactNode;
}

export function DrawerLink({ drawerInputId, onClick, children, ...props }: DrawerLinkProps) {
  function handleClick(event: MouseEvent<HTMLAnchorElement>) {
    onClick?.(event);

    if (event.defaultPrevented) return;

    const input = document.getElementById(drawerInputId) as HTMLInputElement | null;
    if (input?.checked) {
      input.checked = false;
      input.dispatchEvent(new Event("change", { bubbles: true }));
    }
  }

  return (
    <Link {...props} onClick={handleClick}>
      {children}
    </Link>
  );
}
