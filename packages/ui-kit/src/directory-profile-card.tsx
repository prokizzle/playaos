import type { DirectoryProfileCardProps } from "@playaos/ui-default";
import { DirectoryProfileCard as DefaultDirectoryProfileCard } from "@playaos/ui-default";

import { cn } from "./lib/cn.js";

export type { DirectoryProfileCardProps };

export function DirectoryProfileCard({ className, ...props }: DirectoryProfileCardProps) {
  return (
    <DefaultDirectoryProfileCard
      className={cn(
        "border-[var(--playaos-color-border)] shadow-[var(--playaos-shadow-md)]",
        "[&_h2]:text-[var(--playaos-color-foreground)]",
        "[&_h3]:text-[var(--playaos-color-muted-foreground)]",
        "[&_p]:text-[var(--playaos-color-muted-foreground)]",
        "[&_a]:text-[var(--playaos-color-primary)] [&_a:hover]:text-[var(--playaos-color-primary-hover)]",
        "[&_[data-badge]]:bg-[var(--playaos-color-accent)] [&_[data-badge]]:text-[var(--playaos-color-accent-foreground)]",
        className,
      )}
      {...props}
    />
  );
}
