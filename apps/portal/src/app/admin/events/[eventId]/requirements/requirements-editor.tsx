"use client";

import { useActionState } from "react";

import type { Result } from "@playa-os/portal-infra/errors/result";
import { Badge, Button, Checkbox, Field, Input, Textarea } from "@playaos/ui-kit";

export interface EditableRequirement {
  id: string;
  title: string;
  description: string | null;
  required: boolean;
  templateVersion: number;
  completionMode: string;
}

export interface RequirementInput {
  title: string;
  description: string | null;
  required: boolean;
}

export interface RequirementsEditorActions {
  create: (input: RequirementInput) => Promise<Result<{ id: string }>>;
  update: (
    requirementId: string,
    input: RequirementInput & { requireReacknowledgment: boolean },
  ) => Promise<Result<{ id: string; templateVersion: number }>>;
}

interface FormState {
  message: string | null;
  error: string | null;
}

const IDLE: FormState = { message: null, error: null };
const TITLE_MAX = 200;
const DESCRIPTION_MAX = 2000;

function readInput(formData: FormData): RequirementInput {
  const description = String(formData.get("description") ?? "");
  return {
    title: String(formData.get("title") ?? ""),
    description: description.trim() ? description : null,
    required: formData.get("required") === "on",
  };
}

function Feedback({ state }: { state: FormState }) {
  return (
    <>
      <p role="status" aria-live="polite" className="text-sm">
        {state.message}
      </p>
      {state.error && (
        <p role="alert" className="text-error text-sm">
          {state.error}
        </p>
      )}
    </>
  );
}

function RequirementFields({
  idPrefix,
  defaults,
}: {
  idPrefix: string;
  defaults?: Pick<EditableRequirement, "title" | "description" | "required">;
}) {
  return (
    <>
      <Field htmlFor={`${idPrefix}-title`} label="Title">
        <Input
          id={`${idPrefix}-title`}
          name="title"
          required
          maxLength={TITLE_MAX}
          defaultValue={defaults?.title ?? ""}
        />
      </Field>
      <Field htmlFor={`${idPrefix}-description`} label="Description (optional)">
        <Textarea
          id={`${idPrefix}-description`}
          name="description"
          rows={3}
          maxLength={DESCRIPTION_MAX}
          defaultValue={defaults?.description ?? ""}
        />
      </Field>
      <Checkbox
        id={`${idPrefix}-required`}
        name="required"
        label="Required"
        description="Required items count toward each volunteer's readiness."
        defaultChecked={defaults?.required ?? true}
      />
    </>
  );
}

function EditRequirementForm({
  requirement,
  readOnly,
  update,
}: {
  requirement: EditableRequirement;
  readOnly: boolean;
  update: RequirementsEditorActions["update"];
}) {
  const [state, submit, isPending] = useActionState<FormState, FormData>(async (_previous, formData) => {
    try {
      const result = await update(requirement.id, {
        ...readInput(formData),
        requireReacknowledgment: formData.get("requireReacknowledgment") === "on",
      });
      if (!result.success) return { message: null, error: result.error };
      return { message: `Saved. Version ${result.data.templateVersion}.`, error: null };
    } catch {
      return { message: null, error: "Could not save this item. Please try again." };
    }
  }, IDLE);
  const prefix = `requirement-${requirement.id}`;

  return (
    <li className="rounded-lg border border-base-300 p-4">
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Badge tone="ghost" size="sm">
          Version {requirement.templateVersion}
        </Badge>
        {requirement.completionMode === "admin_confirm" && (
          <Badge tone="info" size="sm">
            Organizer confirms
          </Badge>
        )}
      </div>
      <form action={submit} aria-label={`Edit ${requirement.title}`}>
        <fieldset className="space-y-3" disabled={readOnly || isPending}>
          <RequirementFields idPrefix={prefix} defaults={requirement} />
          <Checkbox
            id={`${prefix}-reack`}
            name="requireReacknowledgment"
            label="Require everyone to re-acknowledge"
            description="Starts a new version. Earlier acknowledgments stop counting. Editing text alone keeps them."
          />
          <Button type="submit" variant="primary" size="sm" loading={isPending} loadingLabel="Saving…">
            Save changes
          </Button>
        </fieldset>
        <Feedback state={state} />
      </form>
    </li>
  );
}

function CreateRequirementForm({ create }: { create: RequirementsEditorActions["create"] }) {
  const [state, submit, isPending] = useActionState<FormState, FormData>(async (_previous, formData) => {
    try {
      const result = await create(readInput(formData));
      if (!result.success) return { message: null, error: result.error };
      return { message: "Checklist item added.", error: null };
    } catch {
      return { message: null, error: "Could not add this item. Please try again." };
    }
  }, IDLE);

  return (
    <form action={submit} aria-label="Add a checklist item" className="rounded-lg border border-base-300 p-4">
      <fieldset className="space-y-3" disabled={isPending}>
        <legend className="font-semibold">Add an item</legend>
        <RequirementFields idPrefix="new-requirement" />
        <Button type="submit" variant="primary" size="sm" loading={isPending} loadingLabel="Adding…">
          Add item
        </Button>
      </fieldset>
      <Feedback state={state} />
    </form>
  );
}

/** Create and edit one event's preparation checklist items. Archived events are read-only. */
export function RequirementsEditor({
  requirements,
  readOnly,
  actions,
}: {
  requirements: EditableRequirement[];
  readOnly: boolean;
  actions: RequirementsEditorActions;
}) {
  return (
    <div className="space-y-4">
      {readOnly && <p className="text-base-content/70 text-sm">This event is archived. Its checklist is read-only.</p>}
      {requirements.length === 0 ? (
        <p className="text-base-content/70 text-sm">No checklist items yet.</p>
      ) : (
        <ul className="space-y-3">
          {requirements.map((requirement) => (
            // Keyed by version so a re-acknowledgment resets the form's checkbox.
            <EditRequirementForm
              key={`${requirement.id}:${requirement.templateVersion}`}
              requirement={requirement}
              readOnly={readOnly}
              update={actions.update}
            />
          ))}
        </ul>
      )}
      {!readOnly && <CreateRequirementForm create={actions.create} />}
    </div>
  );
}
