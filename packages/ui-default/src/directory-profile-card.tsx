import type { DirectoryProfileCardProps } from "@playaos/ui";
import { DirectoryProfileCard as HeadlessDirectoryProfileCard } from "@playaos/ui";

import { cn } from "./lib/cn.js";

export type { DirectoryProfileCardProps };

export function DirectoryProfileCard({ className, ...props }: DirectoryProfileCardProps) {
  return (
    <HeadlessDirectoryProfileCard
      className={cn(
        "rounded-xl border border-gray-200 bg-white p-6 shadow-sm",
        "[&_h2]:font-semibold [&_h2]:text-gray-900 [&_h2]:text-lg",
        "[&_h3]:mb-1 [&_h3]:font-semibold [&_h3]:text-gray-500 [&_h3]:text-xs [&_h3]:uppercase [&_h3]:tracking-wide",
        "[&_p]:text-gray-600 [&_p]:text-sm",
        "[&_a:hover]:text-blue-800 [&_a]:text-blue-600 [&_a]:text-sm",
        "[&_[data-badge]]:inline-flex [&_[data-badge]]:items-center [&_[data-badge]]:gap-1 [&_[data-badge]]:rounded-full [&_[data-badge]]:bg-gray-100 [&_[data-badge]]:px-2.5 [&_[data-badge]]:py-0.5 [&_[data-badge]]:font-medium [&_[data-badge]]:text-gray-700 [&_[data-badge]]:text-xs",
        className,
      )}
      {...props}
    />
  );
}
