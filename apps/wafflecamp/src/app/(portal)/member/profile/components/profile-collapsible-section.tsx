"use client";

import type { ReactNode } from "react";

import { ChevronDown } from "lucide-react";

interface ProfileCollapsibleSectionProps {
  title: string;
  children: ReactNode;
  defaultOpen?: boolean;
}

export function ProfileCollapsibleSection({
  title,
  children,
  defaultOpen = true,
}: ProfileCollapsibleSectionProps): React.ReactElement {
  return (
    <details open={defaultOpen} className="group card overflow-hidden bg-base-100 shadow">
      <summary className="card-body cursor-pointer list-none pb-0 [&::-webkit-details-marker]:hidden">
        <div className="flex items-center justify-between">
          <h2 className="card-title">{title}</h2>
          <ChevronDown className="h-5 w-5 shrink-0 text-base-content/40 transition-transform group-open:rotate-180" />
        </div>
      </summary>
      <div className="card-body pt-0">{children}</div>
    </details>
  );
}
