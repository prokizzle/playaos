"use client";

import { Link2 } from "lucide-react";

import type { ProfileFormInstance } from "../profile.types";
import { ProfileCollapsibleSection } from "./profile-collapsible-section";

interface SocialMediaSectionProps {
  form: ProfileFormInstance;
}

export function SocialMediaSection({ form }: SocialMediaSectionProps): React.ReactElement {
  return (
    <ProfileCollapsibleSection title="Social Media">
      <p className="text-base-content/60 text-sm">Connect your social accounts so other campers can find you</p>
      <div className="grid gap-4 md:grid-cols-2">
        <form.Field name="social_media.instagram">
          {({ state, handleChange, handleBlur }) => (
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="social_instagram">
                <Link2 className="mr-1 inline h-4 w-4" />
                Instagram
              </label>
              <input
                id="social_instagram"
                placeholder="@handle"
                className="input input-bordered w-full"
                value={state.value}
                onChange={(event) => handleChange(event.target.value)}
                onBlur={handleBlur}
              />
            </fieldset>
          )}
        </form.Field>
        <form.Field name="social_media.twitter">
          {({ state, handleChange, handleBlur }) => (
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="social_twitter">
                <Link2 className="mr-1 inline h-4 w-4" />X / Twitter
              </label>
              <input
                id="social_twitter"
                placeholder="@handle"
                className="input input-bordered w-full"
                value={state.value}
                onChange={(event) => handleChange(event.target.value)}
                onBlur={handleBlur}
              />
            </fieldset>
          )}
        </form.Field>
        <form.Field name="social_media.tiktok">
          {({ state, handleChange, handleBlur }) => (
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="social_tiktok">
                TikTok
              </label>
              <input
                id="social_tiktok"
                placeholder="@handle"
                className="input input-bordered w-full"
                value={state.value}
                onChange={(event) => handleChange(event.target.value)}
                onBlur={handleBlur}
              />
            </fieldset>
          )}
        </form.Field>
        <form.Field name="social_media.facebook">
          {({ state, handleChange, handleBlur }) => (
            <fieldset className="fieldset">
              <label className="fieldset-legend" htmlFor="social_facebook">
                <Link2 className="mr-1 inline h-4 w-4" />
                Facebook
              </label>
              <input
                id="social_facebook"
                placeholder="Profile URL or name"
                className="input input-bordered w-full"
                value={state.value}
                onChange={(event) => handleChange(event.target.value)}
                onBlur={handleBlur}
              />
            </fieldset>
          )}
        </form.Field>
      </div>
      <form.Field name="show_socials_in_directory">
        {({ state, handleChange }) => (
          <div className="mt-2 flex items-center space-x-2">
            <input
              type="checkbox"
              id="show_socials_in_directory"
              className="checkbox"
              checked={state.value}
              onChange={(event) => handleChange(event.target.checked)}
            />
            <label htmlFor="show_socials_in_directory">Show my social media in the member directory</label>
          </div>
        )}
      </form.Field>
    </ProfileCollapsibleSection>
  );
}
