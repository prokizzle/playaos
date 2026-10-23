import type { JSX } from "react";

import { Link2 } from "lucide-react";

import { type ApplicationSocialPart, parseApplicationSocials } from "@/lib/socials/parse-application-socials";

interface ApplicationSocialsProps {
  socials: string;
}

const renderPart = (part: ApplicationSocialPart, index: number): JSX.Element => {
  if (part.kind === "text") {
    return (
      <span key={`t-${index}`} className="whitespace-pre-wrap text-base-content text-sm">
        {part.value}
      </span>
    );
  }

  return (
    <a
      key={`l-${index}-${part.href}`}
      href={part.href}
      target="_blank"
      rel="noopener noreferrer"
      className="btn btn-outline btn-sm mx-0.5 inline-flex gap-2 align-middle"
      title={part.href}
    >
      <Link2 className="h-4 w-4" aria-hidden />
      <span>{part.label}</span>
    </a>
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
