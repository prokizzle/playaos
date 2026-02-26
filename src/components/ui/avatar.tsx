import Image from "next/image";

import { getInitials } from "@/lib/utils";

interface AvatarProps {
  name: string | null;
  photoUrl?: string | null;
  gravatarUrl?: string | null;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

const sizeClasses = {
  sm: "w-8",
  md: "w-12",
  lg: "w-20",
  xl: "w-24",
};

const textSizeClasses = {
  sm: "text-xs",
  md: "text-sm",
  lg: "text-lg",
  xl: "text-2xl",
};

export function Avatar({ name, photoUrl, gravatarUrl, size = "md", className = "" }: AvatarProps) {
  const displayName = name ?? "";
  const initials = getInitials(displayName);
  const imageUrl = photoUrl || gravatarUrl;

  return (
    <div className={`avatar ${className}`}>
      <div className={`${sizeClasses[size]} relative rounded-full`}>
        {imageUrl ? (
          <Image src={imageUrl} alt={displayName} fill className="rounded-full object-cover" />
        ) : (
          <div className={`flex h-full w-full items-center justify-center bg-base-200 ${textSizeClasses[size]}`}>
            {initials}
          </div>
        )}
      </div>
    </div>
  );
}
