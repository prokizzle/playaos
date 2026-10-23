import Link from "next/link";

import { CheckCircle2, Circle, ExternalLink } from "lucide-react";

import type { CmsOnboardingStep } from "@/lib/cms";

export interface OnboardingStatus {
  pay_dues: boolean;
  pay_rv_dues: boolean;
  owns_rv_shelter: boolean;
  has_shelter: boolean;
}

export interface CampSettings {
  whatsapp_invite_url?: string;
  instagram_url?: string;
  camp_list_url?: string;
}

export interface PendingDocument {
  id: string;
  name: string;
}

interface GettingStartedChecklistProps {
  status: OnboardingStatus;
  settings: CampSettings;
  pendingDocuments?: PendingDocument[];
  cmsSuggestions?: CmsOnboardingStep[];
}

function StatusIcon({ complete }: { complete: boolean }) {
  if (complete) {
    return <CheckCircle2 className="h-5 w-5 shrink-0 text-success" />;
  }
  return <Circle className="h-5 w-5 shrink-0 text-base-content/30" />;
}

interface RequiredItemProps {
  title: string;
  description: string;
  complete: boolean;
  actionUrl?: string;
  actionLabel?: string;
}

function RequiredItem({ title, description, complete, actionUrl, actionLabel }: RequiredItemProps) {
  return (
    <li className="flex items-start gap-3 py-3">
      <StatusIcon complete={complete} />
      <div className="min-w-0 flex-1">
        <span className={`font-medium ${complete ? "text-base-content/60 line-through" : ""}`}>{title}</span>
        <p className={`mt-0.5 text-sm ${complete ? "text-base-content/40" : "text-base-content/60"}`}>{description}</p>
      </div>
      {!complete && actionUrl && (
        <Link href={actionUrl} className="btn btn-primary btn-sm">
          {actionLabel}
        </Link>
      )}
    </li>
  );
}

interface SuggestionItemProps {
  title: string;
  description: string;
  actionUrl?: string;
  actionLabel?: string;
  isExternal?: boolean;
}

function SuggestionItem({ title, description, actionUrl, actionLabel, isExternal }: SuggestionItemProps) {
  return (
    <li className="flex items-start gap-3 py-3">
      <div className="min-w-0 flex-1">
        <span className="font-medium">{title}</span>
        <p className="mt-0.5 text-base-content/60 text-sm">{description}</p>
      </div>
      {actionUrl &&
        (isExternal ? (
          <a href={actionUrl} target="_blank" rel="noopener noreferrer" className="btn btn-outline btn-sm gap-1">
            {actionLabel}
            <ExternalLink className="h-3 w-3" />
          </a>
        ) : (
          <Link href={actionUrl} className="btn btn-outline btn-sm">
            {actionLabel}
          </Link>
        ))}
    </li>
  );
}

export function GettingStartedChecklist({
  status,
  settings,
  pendingDocuments = [],
  cmsSuggestions,
}: GettingStartedChecklistProps) {
  // Required items (tracked with progress)
  const requiredItems = [
    {
      id: "pay_dues",
      title: "Pay Your Dues",
      description: "Sliding scale dues. Secures your spot on the roster.",
      complete: status.pay_dues,
      actionUrl: "/member/pay-dues",
      actionLabel: "Pay Now",
    },
    ...(status.owns_rv_shelter
      ? [
          {
            id: "pay_rv_dues",
            title: "Pay RV Placement Fee",
            description: "Required for all RV/trailer owners to secure your hookup spot.",
            complete: status.pay_rv_dues,
            actionUrl: "/member/pay-rv-fees",
            actionLabel: "Pay Now",
          },
        ]
      : []),
    {
      id: "set_up_shelter",
      title: "Set Up Your Shelter",
      description: "Choose your shelter type and configure your sleeping setup.",
      complete: status.has_shelter,
      actionUrl: "/member/shelter",
      actionLabel: "Set Up",
    },
    // Dynamic document signing steps
    ...pendingDocuments.map((doc) => ({
      id: `doc_${doc.id}`,
      title: `Sign: ${doc.name}`,
      description: "This document requires your signature.",
      complete: false,
      actionUrl: "/member/documents",
      actionLabel: "Sign",
    })),
  ];

  // Suggestion items: CMS overrides hardcoded defaults when available
  const defaultSuggestions = [
    {
      id: "join_whatsapp",
      title: "Join Camp WhatsApp",
      description: "Chat with campmates, share resources, and get important updates.",
      actionUrl: settings.whatsapp_invite_url,
      actionLabel: "Join",
      isExternal: true,
    },
    {
      id: "read_meownual",
      title: "Read the Meownual",
      description: "Our operations guide — everything you need to know.",
      actionUrl: "/member/documents",
      actionLabel: "Read",
      isExternal: false,
    },
    {
      id: "follow_instagram",
      title: "Follow Us on Instagram",
      description: "Stay connected with @wafflesandhouse.",
      actionUrl: settings.instagram_url,
      actionLabel: "Follow",
      isExternal: true,
    },
    {
      id: "browse_camp_list",
      title: "Browse Camp List",
      description: "Community classifieds — find gear, share resources, and connect with campmates.",
      actionUrl: settings.camp_list_url,
      actionLabel: "Browse",
      isExternal: true,
    },
  ];

  const suggestionItems =
    cmsSuggestions && cmsSuggestions.length > 0
      ? cmsSuggestions
          .map((s) => ({
            id: s.stepId,
            title: s.title,
            description: s.description ?? "",
            actionUrl: s.actionUrl ?? undefined,
            actionLabel: s.actionLabel ?? undefined,
            isExternal: s.isExternal ?? false,
          }))
          .filter((s) => s.actionUrl)
      : defaultSuggestions.filter((s) => s.actionUrl);

  const completedCount = requiredItems.filter((s) => s.complete).length;
  const totalRequired = requiredItems.length;
  const allRequiredComplete = requiredItems.every((s) => s.complete);

  // Hide entire card when all required items are done
  if (allRequiredComplete) {
    return null;
  }

  return (
    <div className="card bg-base-100 shadow">
      <div className="card-body">
        <div className="flex items-center justify-between">
          <h2 className="card-title text-lg">Getting Started</h2>
          <span className="text-base-content/60 text-sm">
            {completedCount}/{totalRequired} complete
          </span>
        </div>

        <ul className="divide-y divide-base-200">
          {requiredItems.map((item) => (
            <RequiredItem
              key={item.id}
              title={item.title}
              description={item.description}
              complete={item.complete}
              actionUrl={item.actionUrl}
              actionLabel={item.actionLabel}
            />
          ))}
        </ul>

        {suggestionItems.length > 0 && (
          <>
            <div className="divider text-base-content/40 text-sm before:bg-border after:bg-border">Suggestions</div>
            <ul className="divide-y divide-base-200">
              {suggestionItems.map((item) => (
                <SuggestionItem
                  key={item.id}
                  title={item.title}
                  description={item.description}
                  actionUrl={item.actionUrl}
                  actionLabel={item.actionLabel}
                  isExternal={item.isExternal}
                />
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
