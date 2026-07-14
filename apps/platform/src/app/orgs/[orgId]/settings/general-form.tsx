"use client";

import { useState } from "react";

import { Button } from "@playaos/ui-kit";

import type { GeneralInput } from "./actions";
import { FormFeedback } from "./form-feedback";
import { useSettingsForm } from "./use-settings-form";

interface GeneralFormProps {
  initialValues: {
    name: string;
    slug: string;
    description: string | null;
    tagline: string | null;
    contactEmail: string | null;
    emailFromName?: string;
  };
  actions: {
    updateGeneral: (input: GeneralInput) => Promise<{ success: boolean; error?: string }>;
  };
}

export function GeneralForm({ initialValues, actions }: GeneralFormProps) {
  const { isPending, error, success, submit } = useSettingsForm(actions.updateGeneral, "Failed to update settings");

  const [name, setName] = useState(initialValues.name);
  const [description, setDescription] = useState(initialValues.description ?? "");
  const [tagline, setTagline] = useState(initialValues.tagline ?? "");
  const [contactEmail, setContactEmail] = useState(initialValues.contactEmail ?? "");
  const [emailFromName, setEmailFromName] = useState(initialValues.emailFromName ?? "PlayaOS");

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    submit({
      name: name.trim(),
      description: description.trim() || null,
      tagline: tagline.trim() || null,
      contactEmail: contactEmail.trim() || null,
      emailFromName: emailFromName.trim() || "PlayaOS",
    });
  };

  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      <FormFeedback error={error} success={success} />

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Email Sender Name</legend>
        <input
          type="text"
          aria-label="Email Sender"
          className="input input-bordered w-full bg-base-200"
          value={emailFromName}
          onChange={(e) => setEmailFromName(e.target.value)}
          maxLength={80}
          disabled={isPending}
        />
        <p className="mt-1 text-base-content/60 text-xs">
          Emails send from info@playaos.app unless your camp configures an email integration.
        </p>
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Name</legend>
        <input
          type="text"
          aria-label="Name"
          className="input input-bordered w-full bg-base-200"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={80}
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Subdomain (slug)</legend>
        <p className="font-mono text-base-content/70 text-sm">{initialValues.slug}</p>
        <p className="mt-1 text-base-content/60 text-xs">Renaming the subdomain is not supported here.</p>
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Tagline</legend>
        <input
          type="text"
          aria-label="Tagline"
          className="input input-bordered w-full bg-base-200"
          value={tagline}
          onChange={(e) => setTagline(e.target.value)}
          maxLength={120}
          disabled={isPending}
        />
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Contact Email</legend>
        <input
          type="email"
          aria-label="Contact Email"
          className="input input-bordered w-full bg-base-200"
          value={contactEmail}
          onChange={(e) => setContactEmail(e.target.value)}
          maxLength={254}
          disabled={isPending}
          placeholder="help@yourcamp.org"
        />
        <p className="mt-1 text-base-content/60 text-xs">Shown to members who need financial assistance.</p>
      </fieldset>

      <fieldset className="fieldset">
        <legend className="fieldset-legend">Description</legend>
        <textarea
          aria-label="Description"
          className="textarea textarea-bordered w-full bg-base-200"
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          maxLength={500}
          rows={4}
          disabled={isPending}
        />
      </fieldset>

      <div className="flex justify-end">
        <Button variant="primary" type="submit" loading={isPending}>
          {isPending ? "Saving..." : "Save Changes"}
        </Button>
      </div>
    </form>
  );
}
