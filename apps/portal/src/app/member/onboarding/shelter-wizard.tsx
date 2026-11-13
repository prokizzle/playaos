"use client";

import { useState } from "react";

import Image from "next/image";
import { useRouter } from "next/navigation";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Button } from "@playaos/ui-kit";

import type { RvShelterData, TentShelterData } from "./actions";
import { JoinShelterForm } from "./join-shelter-form";
import { RvShelterForm } from "./rv-shelter-form";
import { TentShelterForm } from "./tent-shelter-form";
import { ShelterWizardStoreProvider, useShelterWizardStore } from "./use-shelter-wizard-store";

export type ShelterPath = "own_shelter" | "rv" | "sharing" | "undecided";

export interface ShelterWizardActions {
  markShelterWizardDone: () => Promise<Result<void>>;
  createShelterAndMarkWizardDone: (data: TentShelterData) => Promise<Result<void>>;
  createRvShelterAndMarkWizardDone: (data: RvShelterData) => Promise<Result<void>>;
  requestShelterJoin: (shelterId: string) => Promise<Result<void>>;
}

const PATHS: { value: ShelterPath; emoji: string; label: string; description: string; primary?: boolean }[] = [
  {
    value: "own_shelter",
    emoji: "🏠",
    label: "I'm bringing my own tent or shelter",
    description: "You'll set up your own tent, shade structure, or other shelter.",
    primary: true,
  },
  {
    value: "rv",
    emoji: "🚛",
    label: "I'm bringing an RV or trailer",
    description: "You'll arrive in a motorhome, trailer, or other vehicle with sleeping quarters.",
    primary: true,
  },
  {
    value: "sharing",
    emoji: "👥",
    label: "I'm sharing with another camper",
    description: "You'll be sleeping in someone else's RV, tent, or shelter.",
    primary: true,
  },
  {
    value: "undecided",
    emoji: "❓",
    label: "I haven't decided yet",
    description: "Skip for now — you can update this later.",
  },
];

interface ShelterWizardProps {
  memberName: string;
  actions: ShelterWizardActions;
  logoSrc?: string;
}

/** The wizard owns its store: a remount (the layout's scope key) starts from the defaults. */
export function ShelterWizard(props: ShelterWizardProps) {
  return (
    <ShelterWizardStoreProvider>
      <ShelterWizardSteps {...props} />
    </ShelterWizardStoreProvider>
  );
}

function ShelterWizardSteps({ memberName, actions, logoSrc }: ShelterWizardProps) {
  const router = useRouter();
  const step = useShelterWizardStore((s) => s.wizardStep);
  const setStep = useShelterWizardStore((s) => s.setWizardStep);
  const reset = useShelterWizardStore((s) => s.reset);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSelect(path: ShelterPath) {
    if (path === "own_shelter") {
      setStep("tent");
      return;
    }

    if (path === "rv") {
      setStep("rv");
      return;
    }

    if (path === "sharing") {
      setStep("join");
      return;
    }

    // undecided — skip wizard and mark done
    setIsSubmitting(true);
    setError(null);

    const result = await actions.markShelterWizardDone();
    if (result.success) {
      reset();
      router.refresh();
    } else {
      setError(result.error ?? "Something went wrong. Please try again.");
      setIsSubmitting(false);
    }
  }

  if (step === "join") {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-8">
        <JoinShelterForm
          actions={{ requestShelterJoin: actions.requestShelterJoin }}
          onBack={() => setStep("select")}
        />
      </div>
    );
  }

  if (step === "tent") {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-8">
        <TentShelterForm
          actions={{ createShelterAndMarkWizardDone: actions.createShelterAndMarkWizardDone }}
          onBack={() => setStep("select")}
        />
      </div>
    );
  }

  if (step === "rv") {
    return (
      <div className="flex min-h-[60vh] items-center justify-center p-8">
        <RvShelterForm
          actions={{
            createRvShelterAndMarkWizardDone: actions.createRvShelterAndMarkWizardDone,
            markShelterWizardDone: actions.markShelterWizardDone,
          }}
          onBack={() => setStep("select")}
        />
      </div>
    );
  }

  return (
    <div className="flex min-h-[60vh] items-center justify-center p-8">
      <div className="w-full max-w-lg space-y-6 text-center">
        <div className="flex justify-center">
          <Image
            src={logoSrc ?? "/logo-nav.png"}
            alt=""
            width={1024}
            height={1024}
            className="fade-in h-48 w-48 animate-in object-contain drop-shadow-xl duration-700 sm:h-64 sm:w-64"
            priority
          />
        </div>

        <div>
          <h1 className="font-bold text-2xl">Where are you sleeping{memberName ? `, ${memberName}` : ""}?</h1>
          <p className="mt-2 text-base-content/60">
            Tell us about your shelter situation so we can help you get set up.
          </p>
        </div>

        {error && (
          <div role="alert" className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <div className="space-y-3 text-left">
          {PATHS.map((path) => (
            <Button
              key={path.value}
              type="button"
              variant={path.primary ? "outline" : "ghost"}
              size="lg"
              className="w-full justify-start gap-3"
              onClick={() => handleSelect(path.value)}
              disabled={isSubmitting}
            >
              {isSubmitting ? (
                <span className="loading loading-spinner" />
              ) : (
                <>
                  <span className="text-xl">{path.emoji}</span>
                  <span className="flex flex-col items-start text-left">
                    <span className="font-semibold">{path.label}</span>
                    <span className="font-normal text-xs opacity-60">{path.description}</span>
                  </span>
                </>
              )}
            </Button>
          ))}
        </div>
      </div>
    </div>
  );
}
