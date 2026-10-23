"use client";

import type { PlayaosBackend } from "@/lib/playaos/flag";
import { APPLY_SIGNUP_BLOCK_NAMES, type ApplySignupBlok } from "@/lib/storyblok/apply-signup";

import { SignupCampInfo } from "./signup-camp-info";
import { SignupEmailForm, type SignupEmailFormActions } from "./signup-email-form";
import { SignupHero } from "./signup-hero";
import { SignupPerks } from "./signup-perks";

interface SignupSectionsProps {
  sections: ApplySignupBlok[];
  actions: SignupEmailFormActions;
  backend?: PlayaosBackend;
}

export function SignupSections({ sections, actions, backend }: SignupSectionsProps) {
  return (
    <>
      {sections.map((blok) => {
        switch (blok.component) {
          case APPLY_SIGNUP_BLOCK_NAMES.hero:
            return <SignupHero key={blok._uid} blok={blok} />;
          case APPLY_SIGNUP_BLOCK_NAMES.perks:
            return <SignupPerks key={blok._uid} blok={blok} />;
          case APPLY_SIGNUP_BLOCK_NAMES.camp_info:
            return <SignupCampInfo key={blok._uid} blok={blok} />;
          case APPLY_SIGNUP_BLOCK_NAMES.email_form:
            return <SignupEmailForm key={blok._uid} blok={blok} actions={actions} backend={backend} />;
          default:
            return null;
        }
      })}
    </>
  );
}
