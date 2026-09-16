import type { JSX } from "react";

import { Button } from "@playaos/ui-kit";
import { Link2 } from "lucide-react";

import {
  type ApplicationSocialPart,
  type ApplicationSocialPlatform,
  parseApplicationSocials,
} from "@/lib/socials/parse-application-socials";

interface ApplicationSocialsProps {
  socials: string;
}

function safeHref(href: string): string {
  try {
    const url = new URL(href);
    return url.protocol === "http:" || url.protocol === "https:" ? href : "#";
  } catch {
    return "#";
  }
}

const platformLabel = (platform: ApplicationSocialPlatform): string => {
  switch (platform) {
    case "instagram":
      return "Instagram";
    case "twitter":
      return "X / Twitter";
    case "tiktok":
      return "TikTok";
    case "facebook":
      return "Facebook";
    case "linkedin":
      return "LinkedIn";
    default:
      return "Link";
  }
};

const renderPart = (part: ApplicationSocialPart, index: number): JSX.Element => {
  if (part.kind === "text") {
    return (
      <span key={`t-${index}`} className="whitespace-pre-wrap text-base-content text-sm">
        {part.value}
      </span>
    );
  }

  return (
    <Button key={`l-${index}-${part.href}`} asChild variant="outline" size="sm" className="mx-0.5 gap-2">
      <a
        href={safeHref(part.href)}
        target="_blank"
        rel="noopener noreferrer"
        title={part.href}
        aria-label={`Open ${platformLabel(part.platform)} profile ${part.label}`}
      >
        <Link2 className="h-4 w-4" aria-hidden />
        <span>{part.label}</span>
      </a>
    </Button>
  );
};

export const ApplicationSocials = ({ socials }: ApplicationSocialsProps): JSX.Element => {
  const parts = parseApplicationSocials(socials);
  const hasLinks = parts.some((p) => p.kind === "link");

  if (!hasLinks) {
    return <p className="whitespace-pre-wrap text-base-content text-sm">{socials}</p>;
  }

  return <div className="flex flex-wrap items-center gap-y-2">{parts.map(renderPart)}</div>;
};
