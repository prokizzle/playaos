# Application Wizard Implementation Plan

> **For Claude:** REQUIRED SUB-SKILL: Use superpowers:executing-plans to implement this plan task-by-task.

**Goal:** Replace single-page application form with 5-step wizard featuring conditional logic, autosave, and resume via magic link.

**Architecture:** Client-side wizard with react-hook-form persisting to server via autosave. Each step validates independently. Drafts stored in applications table with `status: 'draft'`. Resume flow uses existing magic link infrastructure.

**Tech Stack:** Next.js 16, React Hook Form, Zod, Supabase, shadcn/ui components

---

## Task 1: Database Migration

**Files:**
- Create: `supabase/migrations/00021_add_wizard_fields.sql`

**Step 1: Write the migration**

```sql
-- Add wizard-specific columns to applications table
ALTER TABLE applications
ADD COLUMN IF NOT EXISTS draft_step INTEGER,
ADD COLUMN IF NOT EXISTS build_available BOOLEAN,
ADD COLUMN IF NOT EXISTS strike_available BOOLEAN,
ADD COLUMN IF NOT EXISTS build_skills TEXT,
ADD COLUMN IF NOT EXISTS build_arrival TEXT,
ADD COLUMN IF NOT EXISTS strike_departure TEXT,
ADD COLUMN IF NOT EXISTS strike_help TEXT;

-- Add draft status to allowed statuses
ALTER TABLE applications DROP CONSTRAINT IF EXISTS applications_status_check;
ALTER TABLE applications ADD CONSTRAINT applications_status_check
  CHECK (status IN (
    'draft', 'pending', 'invite_sent', 'interview_scheduled', 'interviewed',
    'approved', 'rejected', 'waitlisted'
  ));

-- Index for finding drafts by member
CREATE INDEX IF NOT EXISTS idx_applications_draft ON applications(member_id, status) WHERE status = 'draft';

-- Comments
COMMENT ON COLUMN applications.draft_step IS 'Current wizard step (1-5), null when submitted';
COMMENT ON COLUMN applications.build_available IS 'Can help with build week';
COMMENT ON COLUMN applications.strike_available IS 'Can help with strike/cleanup';
```

**Step 2: Apply migration locally**

Run: `supabase db push`
Expected: Migration applies successfully

**Step 3: Commit**

```bash
git add supabase/migrations/00021_add_wizard_fields.sql
git commit -m "feat: add wizard fields to applications table"
```

---

## Task 2: Update Zod Schema and Types

**Files:**
- Modify: `src/app/(public)/apply/actions.ts`

**Step 1: Update the schema with new fields**

Replace the existing `applicationSchema` with:

```typescript
// Per-step validation schemas
export const step1Schema = z.object({
  first_name: z.string().min(1, "First name is required"),
  last_name: z.string().min(1, "Last name is required"),
  email: z.string().email("Invalid email address"),
  phone: z.string().min(10, "Phone number is required"),
  referral_code: z.string().optional(),
});

export const step2Schema = z.object({
  how_heard: z.string().min(1, "Please tell us how you heard about us"),
  burning_man_before: z.enum(["yes", "no"], { required_error: "Please select an option" }),
});

export const step3Schema = z.object({
  shelter_type: z.enum(["joining_rv", "bringing_rv", "shiftpod_tent", "car_truck"], {
    required_error: "Please select a shelter type",
  }),
  shelter_mates: z.string().optional(),
  ticket_status: z.enum(["looking", "have_ticket"], { required_error: "Please select your ticket status" }),
});

export const step4Schema = z.object({
  build_available: z.boolean(),
  build_arrival: z.string().optional(),
  build_skills: z.string().optional(),
  strike_available: z.boolean(),
  strike_departure: z.string().optional(),
  strike_help: z.string().optional(),
}).refine(
  (data) => !data.build_available || (data.build_arrival && data.build_skills),
  { message: "Please provide build details", path: ["build_arrival"] }
).refine(
  (data) => !data.strike_available || (data.strike_departure && data.strike_help),
  { message: "Please provide strike details", path: ["strike_departure"] }
);

export const step5Schema = z.object({
  about_yourself: z.string().min(50, "Please write at least 50 characters about yourself"),
  agrees_to_principles: z.literal(true, { errorMap: () => ({ message: "You must agree to the 10 Principles" }) }),
});

// Combined schema for full submission
export const applicationSchema = step1Schema
  .merge(step2Schema)
  .merge(step3Schema.omit({ shelter_mates: true }))
  .extend({ shelter_mates: z.string().optional() })
  .merge(z.object({
    build_available: z.boolean(),
    build_arrival: z.string().optional(),
    build_skills: z.string().optional(),
    strike_available: z.boolean(),
    strike_departure: z.string().optional(),
    strike_help: z.string().optional(),
  }))
  .merge(step5Schema);

export type ApplicationFormData = z.infer<typeof applicationSchema>;
export type Step1Data = z.infer<typeof step1Schema>;
export type Step2Data = z.infer<typeof step2Schema>;
export type Step3Data = z.infer<typeof step3Schema>;
export type Step4Data = z.infer<typeof step4Schema>;
export type Step5Data = z.infer<typeof step5Schema>;
```

**Step 2: Run TypeScript check**

Run: `npx tsc --noEmit`
Expected: No type errors

**Step 3: Commit**

```bash
git add src/app/(public)/apply/actions.ts
git commit -m "feat: add per-step validation schemas for wizard"
```

---

## Task 3: Add Draft Server Actions

**Files:**
- Modify: `src/app/(public)/apply/actions.ts`

**Step 1: Add saveDraft action**

Add after the schema definitions:

```typescript
export async function saveDraft(
  email: string,
  formData: Partial<ApplicationFormData>,
  step: number
) {
  const supabase = await createClient();

  try {
    // Find or create member
    let { data: member } = await supabase
      .from("members")
      .select("id")
      .eq("email", email)
      .single();

    if (!member) {
      const fullName = formData.first_name && formData.last_name
        ? `${formData.first_name} ${formData.last_name}`
        : "Draft Applicant";

      const { data: newMember, error: memberError } = await supabase
        .from("members")
        .insert({
          name: fullName,
          email,
          phone: formData.phone || "",
          status: "registered",
          role: "applicant",
        })
        .select("id")
        .single();

      if (memberError) {
        Sentry.captureException(memberError, { tags: { action: "saveDraft" } });
        return { error: "Failed to save draft" };
      }
      member = newMember;
    }

    const currentYear = new Date().getFullYear();

    // Upsert draft application
    const { error: appError } = await supabase
      .from("applications")
      .upsert({
        member_id: member.id,
        year: currentYear,
        status: "draft",
        draft_step: step,
        how_heard: formData.how_heard || null,
        burning_man_before: formData.burning_man_before === "yes",
        shelter_type: formData.shelter_type || null,
        shelter_mates: formData.shelter_mates || null,
        ticket_status: formData.ticket_status || null,
        build_available: formData.build_available ?? null,
        build_arrival: formData.build_arrival || null,
        build_skills: formData.build_skills || null,
        strike_available: formData.strike_available ?? null,
        strike_departure: formData.strike_departure || null,
        strike_help: formData.strike_help || null,
        why_join: formData.about_yourself || null,
        agrees_to_principles: formData.agrees_to_principles ?? false,
      }, {
        onConflict: "member_id,year",
      });

    if (appError) {
      Sentry.captureException(appError, { tags: { action: "saveDraft" } });
      return { error: "Failed to save draft" };
    }

    // Update member name if provided
    if (formData.first_name && formData.last_name) {
      await supabase
        .from("members")
        .update({
          name: `${formData.first_name} ${formData.last_name}`,
          phone: formData.phone || undefined,
        })
        .eq("id", member.id);
    }

    return { success: true };
  } catch (err) {
    Sentry.captureException(err, { tags: { action: "saveDraft" } });
    return { error: "Failed to save draft" };
  }
}
```

**Step 2: Add getDraft action**

```typescript
export async function getDraft(email: string) {
  const supabase = await createClient();

  try {
    const currentYear = new Date().getFullYear();

    const { data: member } = await supabase
      .from("members")
      .select("id, name, phone")
      .eq("email", email)
      .single();

    if (!member) {
      return { draft: null };
    }

    const { data: application } = await supabase
      .from("applications")
      .select("*")
      .eq("member_id", member.id)
      .eq("year", currentYear)
      .eq("status", "draft")
      .single();

    if (!application) {
      return { draft: null };
    }

    // Parse name into first/last
    const nameParts = member.name.split(" ");
    const firstName = nameParts[0] || "";
    const lastName = nameParts.slice(1).join(" ") || "";

    return {
      draft: {
        step: application.draft_step || 1,
        formData: {
          first_name: firstName,
          last_name: lastName,
          email,
          phone: member.phone || "",
          how_heard: application.how_heard || "",
          burning_man_before: application.burning_man_before ? "yes" : "no",
          shelter_type: application.shelter_type || undefined,
          shelter_mates: application.shelter_mates || "",
          ticket_status: application.ticket_status || undefined,
          build_available: application.build_available ?? false,
          build_arrival: application.build_arrival || "",
          build_skills: application.build_skills || "",
          strike_available: application.strike_available ?? false,
          strike_departure: application.strike_departure || "",
          strike_help: application.strike_help || "",
          about_yourself: application.why_join || "",
          agrees_to_principles: application.agrees_to_principles ?? false,
        } as Partial<ApplicationFormData>,
      },
    };
  } catch (err) {
    Sentry.captureException(err, { tags: { action: "getDraft" } });
    return { draft: null };
  }
}
```

**Step 3: Add sendResumeLink action**

```typescript
export async function sendResumeLink(email: string) {
  const supabase = await createClient();

  try {
    // Check if draft exists
    const { draft } = await getDraft(email);
    if (!draft) {
      return { error: "No draft application found for this email" };
    }

    // Send magic link using Supabase auth
    const { error } = await supabase.auth.signInWithOtp({
      email,
      options: {
        emailRedirectTo: `${process.env.NEXT_PUBLIC_APP_URL}/apply?resume=true`,
      },
    });

    if (error) {
      Sentry.captureException(error, { tags: { action: "sendResumeLink" } });
      return { error: "Failed to send resume link" };
    }

    return { success: true };
  } catch (err) {
    Sentry.captureException(err, { tags: { action: "sendResumeLink" } });
    return { error: "Failed to send resume link" };
  }
}
```

**Step 4: Update submitApplication to delete draft status**

In the existing `submitApplication` function, change:
```typescript
status: "pending",
```
to:
```typescript
status: "pending",
draft_step: null,
```

**Step 5: Run TypeScript check**

Run: `npx tsc --noEmit`
Expected: No type errors

**Step 6: Commit**

```bash
git add src/app/(public)/apply/actions.ts
git commit -m "feat: add draft save/resume server actions"
```

---

## Task 4: Create Wizard Progress Component

**Files:**
- Create: `src/app/(public)/apply/components/wizard-progress.tsx`

**Step 1: Create the component**

```typescript
"use client";

import { Check } from "lucide-react";

import { cn } from "@/lib/utils";

interface WizardProgressProps {
  currentStep: number;
  totalSteps: number;
  saveStatus?: "idle" | "saving" | "saved" | "error";
}

export function WizardProgress({ currentStep, totalSteps, saveStatus }: WizardProgressProps) {
  return (
    <div className="flex flex-col items-center gap-2">
      <div className="flex items-center gap-2">
        {Array.from({ length: totalSteps }, (_, i) => {
          const step = i + 1;
          const isComplete = step < currentStep;
          const isCurrent = step === currentStep;

          return (
            <div
              key={step}
              className={cn(
                "flex h-3 w-3 items-center justify-center rounded-full transition-all",
                isComplete && "bg-primary",
                isCurrent && "bg-primary ring-2 ring-primary ring-offset-2",
                !isComplete && !isCurrent && "border-2 border-muted-foreground/30"
              )}
            >
              {isComplete && <Check className="h-2 w-2 text-primary-foreground" />}
            </div>
          );
        })}
      </div>
      {saveStatus && saveStatus !== "idle" && (
        <p className="text-muted-foreground text-xs">
          {saveStatus === "saving" && "Saving..."}
          {saveStatus === "saved" && "Saved"}
          {saveStatus === "error" && "Failed to save"}
        </p>
      )}
    </div>
  );
}
```

**Step 2: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```bash
git add src/app/(public)/apply/components/wizard-progress.tsx
git commit -m "feat: add wizard progress dots component"
```

---

## Task 5: Create Wizard Navigation Component

**Files:**
- Create: `src/app/(public)/apply/components/wizard-navigation.tsx`

**Step 1: Create the component**

```typescript
"use client";

import { Button } from "@/components/ui/button";

interface WizardNavigationProps {
  currentStep: number;
  totalSteps: number;
  onBack: () => void;
  onNext: () => void;
  isSubmitting?: boolean;
  canProceed?: boolean;
}

export function WizardNavigation({
  currentStep,
  totalSteps,
  onBack,
  onNext,
  isSubmitting,
  canProceed = true,
}: WizardNavigationProps) {
  const isFirstStep = currentStep === 1;
  const isLastStep = currentStep === totalSteps;

  return (
    <div className="flex justify-between gap-4 pt-6">
      {!isFirstStep ? (
        <Button type="button" variant="outline" onClick={onBack} disabled={isSubmitting}>
          Back
        </Button>
      ) : (
        <div />
      )}
      <Button type="button" onClick={onNext} disabled={isSubmitting || !canProceed}>
        {isSubmitting ? "Submitting..." : isLastStep ? "Submit Application" : "Next"}
      </Button>
    </div>
  );
}
```

**Step 2: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```bash
git add src/app/(public)/apply/components/wizard-navigation.tsx
git commit -m "feat: add wizard navigation component"
```

---

## Task 6: Create Step 1 - Contact Component

**Files:**
- Create: `src/app/(public)/apply/components/step-1-contact.tsx`

**Step 1: Create the component**

```typescript
"use client";

import { UseFormReturn } from "react-hook-form";

import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

import { type ApplicationFormData } from "../actions";

interface Step1ContactProps {
  form: UseFormReturn<ApplicationFormData>;
  referrer: { id: string; displayName: string } | null;
  onClearReferrer: () => void;
}

export function Step1Contact({ form, referrer, onClearReferrer }: Step1ContactProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Welcome! Let's start with your info</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="grid gap-4 md:grid-cols-2">
          <div className="space-y-2">
            <Label htmlFor="first_name">First Name *</Label>
            <Input id="first_name" {...form.register("first_name")} />
            {form.formState.errors.first_name && (
              <p className="text-destructive text-sm">{form.formState.errors.first_name.message}</p>
            )}
          </div>
          <div className="space-y-2">
            <Label htmlFor="last_name">Last Name *</Label>
            <Input id="last_name" {...form.register("last_name")} />
            {form.formState.errors.last_name && (
              <p className="text-destructive text-sm">{form.formState.errors.last_name.message}</p>
            )}
          </div>
        </div>

        <div className="space-y-2">
          <Label htmlFor="email">Email *</Label>
          <Input id="email" type="email" {...form.register("email")} />
          {form.formState.errors.email && (
            <p className="text-destructive text-sm">{form.formState.errors.email.message}</p>
          )}
        </div>

        <div className="space-y-2">
          <Label htmlFor="phone">Phone *</Label>
          <Input id="phone" type="tel" {...form.register("phone")} />
          {form.formState.errors.phone && (
            <p className="text-destructive text-sm">{form.formState.errors.phone.message}</p>
          )}
        </div>

        {referrer && (
          <div className="flex items-center gap-2 pt-2">
            <Badge variant="secondary" className="px-3 py-1">
              Referred by {referrer.displayName}
            </Badge>
            <Button type="button" variant="ghost" size="sm" onClick={onClearReferrer}>
              ×
            </Button>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
```

**Step 2: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```bash
git add src/app/(public)/apply/components/step-1-contact.tsx
git commit -m "feat: add Step 1 contact component"
```

---

## Task 7: Create Step 2 - Connection Component

**Files:**
- Create: `src/app/(public)/apply/components/step-2-connection.tsx`

**Step 1: Create the component**

```typescript
"use client";

import { Loader2, Search } from "lucide-react";
import { UseFormReturn } from "react-hook-form";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";

import { type ApplicationFormData } from "../actions";

interface Step2ConnectionProps {
  form: UseFormReturn<ApplicationFormData>;
  referrer: { id: string; displayName: string } | null;
  searchQuery: string;
  searchResults: { id: string; displayName: string }[];
  isSearching: boolean;
  onSearchChange: (query: string) => void;
  onSelectReferrer: (member: { id: string; displayName: string }) => void;
  onClearReferrer: () => void;
}

export function Step2Connection({
  form,
  referrer,
  searchQuery,
  searchResults,
  isSearching,
  onSearchChange,
  onSelectReferrer,
  onClearReferrer,
}: Step2ConnectionProps) {
  const burningManBefore = form.watch("burning_man_before");

  return (
    <Card>
      <CardHeader>
        <CardTitle>Your Connection to Waffles & House</CardTitle>
        <CardDescription>Tell us how you found us</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-2">
          <Label htmlFor="how_heard">How did you hear about us? *</Label>
          <Textarea
            id="how_heard"
            rows={3}
            placeholder="Tell us how you found out about Waffles & House..."
            {...form.register("how_heard")}
          />
          {form.formState.errors.how_heard && (
            <p className="text-destructive text-sm">{form.formState.errors.how_heard.message}</p>
          )}
        </div>

        {/* Referral Lookup */}
        <div className="space-y-2">
          <Label>Were you referred by a current member?</Label>
          {referrer ? (
            <div className="flex items-center gap-2">
              <Badge variant="secondary" className="px-3 py-1">
                Referred by {referrer.displayName}
              </Badge>
              <Button type="button" variant="ghost" size="sm" onClick={onClearReferrer}>
                ×
              </Button>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="relative">
                <Search className="-translate-y-1/2 absolute top-1/2 left-3 h-4 w-4 text-muted-foreground" />
                <Input
                  placeholder="Search for a member..."
                  value={searchQuery}
                  onChange={(e) => onSearchChange(e.target.value)}
                  className="pl-9"
                />
                {isSearching && (
                  <Loader2 className="-translate-y-1/2 absolute top-1/2 right-3 h-4 w-4 animate-spin" />
                )}
              </div>
              {searchResults.length > 0 && (
                <div className="divide-y rounded-md border">
                  {searchResults.map((member) => (
                    <button
                      key={member.id}
                      type="button"
                      className="w-full px-3 py-2 text-left hover:bg-muted"
                      onClick={() => onSelectReferrer(member)}
                    >
                      {member.displayName}
                    </button>
                  ))}
                </div>
              )}
              <p className="text-muted-foreground text-sm">Optional</p>
            </div>
          )}
        </div>

        <div className="space-y-2">
          <Label>Have you been to Burning Man before? *</Label>
          <RadioGroup
            value={form.watch("burning_man_before")}
            onValueChange={(value) => form.setValue("burning_man_before", value as "yes" | "no")}
          >
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="yes" id="bm-yes" />
              <Label htmlFor="bm-yes">Yes</Label>
            </div>
            <div className="flex items-center space-x-2">
              <RadioGroupItem value="no" id="bm-no" />
              <Label htmlFor="bm-no">No</Label>
            </div>
          </RadioGroup>
          {form.formState.errors.burning_man_before && (
            <p className="text-destructive text-sm">{form.formState.errors.burning_man_before.message}</p>
          )}
        </div>

        {burningManBefore === "no" && (
          <Alert>
            <AlertDescription>
              Welcome! We love first-timers. Our camp will help you prepare for your first burn.
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
```

**Step 2: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```bash
git add src/app/(public)/apply/components/step-2-connection.tsx
git commit -m "feat: add Step 2 connection component"
```

---

## Task 8: Create Step 3 - Logistics Component

**Files:**
- Create: `src/app/(public)/apply/components/step-3-logistics.tsx`

**Step 1: Create the component**

```typescript
"use client";

import { UseFormReturn } from "react-hook-form";

import { Alert, AlertDescription } from "@/components/ui/alert";
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";

import { type ApplicationFormData } from "../actions";

const shelterTypes = [
  { value: "joining_rv", label: "I'm joining an existing RV" },
  { value: "bringing_rv", label: "I'm bringing an RV" },
  { value: "shiftpod_tent", label: "Shiftpod / Tent" },
  { value: "car_truck", label: "Car / Truck" },
];

const ticketOptions = [
  { value: "looking", label: "I'm looking for a ticket" },
  { value: "have_ticket", label: "I have a ticket and I'm ready!" },
];

interface Step3LogisticsProps {
  form: UseFormReturn<ApplicationFormData>;
}

export function Step3Logistics({ form }: Step3LogisticsProps) {
  const shelterType = form.watch("shelter_type");
  const ticketStatus = form.watch("ticket_status");
  const showShelterMates = shelterType && shelterType !== "car_truck";

  return (
    <Card>
      <CardHeader>
        <CardTitle>Logistics</CardTitle>
        <CardDescription>How you'll be camping with us</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-2">
          <Label>Shelter Type *</Label>
          <RadioGroup
            value={shelterType}
            onValueChange={(value) =>
              form.setValue("shelter_type", value as "joining_rv" | "bringing_rv" | "shiftpod_tent" | "car_truck")
            }
          >
            {shelterTypes.map((type) => (
              <div key={type.value} className="flex items-center space-x-2">
                <RadioGroupItem value={type.value} id={`shelter-${type.value}`} />
                <Label htmlFor={`shelter-${type.value}`}>{type.label}</Label>
              </div>
            ))}
          </RadioGroup>
          {form.formState.errors.shelter_type && (
            <p className="text-destructive text-sm">{form.formState.errors.shelter_type.message}</p>
          )}
        </div>

        {showShelterMates && (
          <div className="space-y-2">
            <Label htmlFor="shelter_mates">Who's sharing your shelter?</Label>
            <Textarea
              id="shelter_mates"
              rows={2}
              placeholder="List the names of people sharing your shelter..."
              {...form.register("shelter_mates")}
            />
          </div>
        )}

        <div className="space-y-2">
          <Label>Ticket Status *</Label>
          <RadioGroup
            value={ticketStatus}
            onValueChange={(value) => form.setValue("ticket_status", value as "looking" | "have_ticket")}
          >
            {ticketOptions.map((option) => (
              <div key={option.value} className="flex items-center space-x-2">
                <RadioGroupItem value={option.value} id={`ticket-${option.value}`} />
                <Label htmlFor={`ticket-${option.value}`}>{option.label}</Label>
              </div>
            ))}
          </RadioGroup>
          {form.formState.errors.ticket_status && (
            <p className="text-destructive text-sm">{form.formState.errors.ticket_status.message}</p>
          )}
        </div>

        {ticketStatus === "looking" && (
          <Alert>
            <AlertDescription>
              We sometimes have access to tickets for committed members. Being accepted to camp doesn't guarantee a
              ticket, but we'll do our best to help.
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
```

**Step 2: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```bash
git add src/app/(public)/apply/components/step-3-logistics.tsx
git commit -m "feat: add Step 3 logistics component"
```

---

## Task 9: Create Step 4 - Participation Component

**Files:**
- Create: `src/app/(public)/apply/components/step-4-participation.tsx`

**Step 1: Create the component**

```typescript
"use client";

import { UseFormReturn } from "react-hook-form";

import { Card, CardContent, CardDescription, CardHeader, CardTitle } from "@/components/ui/card";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";

import { type ApplicationFormData } from "../actions";

interface Step4ParticipationProps {
  form: UseFormReturn<ApplicationFormData>;
}

export function Step4Participation({ form }: Step4ParticipationProps) {
  const buildAvailable = form.watch("build_available");
  const strikeAvailable = form.watch("strike_available");

  return (
    <Card>
      <CardHeader>
        <CardTitle>Participation</CardTitle>
        <CardDescription>Help us build and break down camp</CardDescription>
      </CardHeader>
      <CardContent className="space-y-6">
        {/* Build Section */}
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Can you help with build week? *</Label>
            <RadioGroup
              value={buildAvailable === true ? "yes" : buildAvailable === false ? "no" : undefined}
              onValueChange={(value) => form.setValue("build_available", value === "yes")}
            >
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="yes" id="build-yes" />
                <Label htmlFor="build-yes">Yes</Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="no" id="build-no" />
                <Label htmlFor="build-no">No</Label>
              </div>
            </RadioGroup>
          </div>

          {buildAvailable && (
            <div className="space-y-4 border-l-2 border-primary/20 pl-4">
              <div className="space-y-2">
                <Label htmlFor="build_arrival">When can you arrive for build? *</Label>
                <Textarea
                  id="build_arrival"
                  rows={2}
                  placeholder="e.g., I can arrive on Saturday Aug 24th..."
                  {...form.register("build_arrival")}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="build_skills">What skills can you contribute? *</Label>
                <Textarea
                  id="build_skills"
                  rows={2}
                  placeholder="e.g., I'm good with power tools, cooking, organizing..."
                  {...form.register("build_skills")}
                />
              </div>
            </div>
          )}
        </div>

        {/* Strike Section */}
        <div className="space-y-4">
          <div className="space-y-2">
            <Label>Can you help with strike/cleanup? *</Label>
            <RadioGroup
              value={strikeAvailable === true ? "yes" : strikeAvailable === false ? "no" : undefined}
              onValueChange={(value) => form.setValue("strike_available", value === "yes")}
            >
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="yes" id="strike-yes" />
                <Label htmlFor="strike-yes">Yes</Label>
              </div>
              <div className="flex items-center space-x-2">
                <RadioGroupItem value="no" id="strike-no" />
                <Label htmlFor="strike-no">No</Label>
              </div>
            </RadioGroup>
          </div>

          {strikeAvailable && (
            <div className="space-y-4 border-l-2 border-primary/20 pl-4">
              <div className="space-y-2">
                <Label htmlFor="strike_departure">When can you stay for strike? *</Label>
                <Textarea
                  id="strike_departure"
                  rows={2}
                  placeholder="e.g., I can stay until Tuesday Sept 3rd..."
                  {...form.register("strike_departure")}
                />
              </div>
              <div className="space-y-2">
                <Label htmlFor="strike_help">How can you help with cleanup? *</Label>
                <Textarea
                  id="strike_help"
                  rows={2}
                  placeholder="e.g., I'm good at packing, cleaning, heavy lifting..."
                  {...form.register("strike_help")}
                />
              </div>
            </div>
          )}
        </div>
      </CardContent>
    </Card>
  );
}
```

**Step 2: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```bash
git add src/app/(public)/apply/components/step-4-participation.tsx
git commit -m "feat: add Step 4 participation component"
```

---

## Task 10: Create Step 5 - About You Component

**Files:**
- Create: `src/app/(public)/apply/components/step-5-about.tsx`

**Step 1: Create the component**

```typescript
"use client";

import { UseFormReturn } from "react-hook-form";

import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import { Textarea } from "@/components/ui/textarea";

import { type ApplicationFormData } from "../actions";

interface Step5AboutProps {
  form: UseFormReturn<ApplicationFormData>;
}

export function Step5About({ form }: Step5AboutProps) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>Almost done! Tell us about yourself</CardTitle>
      </CardHeader>
      <CardContent className="space-y-6">
        <div className="space-y-2">
          <Label htmlFor="about_yourself">Tell us about yourself *</Label>
          <Textarea
            id="about_yourself"
            rows={5}
            placeholder="What brings you to Burning Man? What are you excited about? What do you hope to contribute to our camp?"
            {...form.register("about_yourself")}
          />
          <p className="text-muted-foreground text-sm">Minimum 50 characters</p>
          {form.formState.errors.about_yourself && (
            <p className="text-destructive text-sm">{form.formState.errors.about_yourself.message}</p>
          )}
        </div>

        <div className="flex items-start space-x-3">
          <Checkbox
            id="agrees_to_principles"
            checked={form.watch("agrees_to_principles")}
            onCheckedChange={(checked) =>
              form.setValue("agrees_to_principles", checked === true ? true : (false as unknown as true))
            }
          />
          <div className="space-y-1">
            <Label htmlFor="agrees_to_principles" className="cursor-pointer">
              I have read the{" "}
              <a
                href="https://burningman.org/about/10-principles/"
                target="_blank"
                rel="noopener noreferrer"
                className="text-primary underline hover:no-underline"
              >
                10 Principles of Burning Man
              </a>{" "}
              and I agree to participate. *
            </Label>
            {form.formState.errors.agrees_to_principles && (
              <p className="text-destructive text-sm">{form.formState.errors.agrees_to_principles.message}</p>
            )}
          </div>
        </div>
      </CardContent>
    </Card>
  );
}
```

**Step 2: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```bash
git add src/app/(public)/apply/components/step-5-about.tsx
git commit -m "feat: add Step 5 about component"
```

---

## Task 11: Create Main Wizard Component

**Files:**
- Create: `src/app/(public)/apply/application-wizard.tsx`

**Step 1: Create the wizard orchestrator**

```typescript
"use client";

import { useCallback, useEffect, useState } from "react";

import { useSearchParams } from "next/navigation";

import { zodResolver } from "@hookform/resolvers/zod";
import { useForm } from "react-hook-form";

import { Alert, AlertDescription } from "@/components/ui/alert";

import {
  type ApplicationFormData,
  applicationSchema,
  getDraft,
  getReferrerByCode,
  saveDraft,
  searchMembers,
  step1Schema,
  step2Schema,
  step3Schema,
  step4Schema,
  step5Schema,
  submitApplication,
} from "./actions";
import { Step1Contact } from "./components/step-1-contact";
import { Step2Connection } from "./components/step-2-connection";
import { Step3Logistics } from "./components/step-3-logistics";
import { Step4Participation } from "./components/step-4-participation";
import { Step5About } from "./components/step-5-about";
import { WizardNavigation } from "./components/wizard-navigation";
import { WizardProgress } from "./components/wizard-progress";

const TOTAL_STEPS = 5;

const stepSchemas = [step1Schema, step2Schema, step3Schema, step4Schema, step5Schema];

export function ApplicationWizard() {
  const searchParams = useSearchParams();
  const refCode = searchParams.get("ref");
  const isResume = searchParams.get("resume") === "true";

  const [currentStep, setCurrentStep] = useState(1);
  const [error, setError] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [saveStatus, setSaveStatus] = useState<"idle" | "saving" | "saved" | "error">("idle");
  const [referrer, setReferrer] = useState<{ id: string; displayName: string } | null>(null);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<{ id: string; displayName: string }[]>([]);
  const [isSearching, setIsSearching] = useState(false);
  const [isLoading, setIsLoading] = useState(isResume);

  const form = useForm<ApplicationFormData>({
    resolver: zodResolver(applicationSchema),
    defaultValues: {
      first_name: "",
      last_name: "",
      email: "",
      phone: "",
      referral_code: refCode || "",
      how_heard: "",
      burning_man_before: undefined,
      shelter_type: undefined,
      shelter_mates: "",
      ticket_status: undefined,
      build_available: false,
      build_arrival: "",
      build_skills: "",
      strike_available: false,
      strike_departure: "",
      strike_help: "",
      about_yourself: "",
      agrees_to_principles: false as unknown as true,
    },
    mode: "onChange",
  });

  // Load draft if resuming
  useEffect(() => {
    async function loadDraft() {
      if (!isResume) return;

      // Get email from session (user just logged in via magic link)
      const email = form.getValues("email");
      if (!email) {
        setIsLoading(false);
        return;
      }

      const result = await getDraft(email);
      if (result.draft) {
        Object.entries(result.draft.formData).forEach(([key, value]) => {
          if (value !== undefined) {
            form.setValue(key as keyof ApplicationFormData, value as never);
          }
        });
        setCurrentStep(result.draft.step);
      }
      setIsLoading(false);
    }
    loadDraft();
  }, [isResume, form]);

  // Look up referrer from URL param
  useEffect(() => {
    async function lookupReferrer() {
      if (refCode) {
        const result = await getReferrerByCode(refCode);
        if (result) {
          setReferrer(result);
        }
      }
    }
    lookupReferrer();
  }, [refCode]);

  // Search for members (debounced)
  useEffect(() => {
    async function search() {
      if (searchQuery.length < 2) {
        setSearchResults([]);
        return;
      }

      setIsSearching(true);
      const results = await searchMembers(searchQuery);
      setSearchResults(results);
      setIsSearching(false);
    }

    const debounce = setTimeout(search, 300);
    return () => clearTimeout(debounce);
  }, [searchQuery]);

  // Autosave (debounced)
  const autosave = useCallback(async () => {
    const email = form.getValues("email");
    if (!email || currentStep < 1) return;

    setSaveStatus("saving");
    const result = await saveDraft(email, form.getValues(), currentStep);
    setSaveStatus(result.error ? "error" : "saved");

    // Reset to idle after 2 seconds
    setTimeout(() => setSaveStatus("idle"), 2000);
  }, [form, currentStep]);

  useEffect(() => {
    const subscription = form.watch(() => {
      const email = form.getValues("email");
      if (email && currentStep >= 1) {
        const debounce = setTimeout(autosave, 1000);
        return () => clearTimeout(debounce);
      }
    });
    return () => subscription.unsubscribe();
  }, [form, currentStep, autosave]);

  async function validateCurrentStep(): Promise<boolean> {
    const schema = stepSchemas[currentStep - 1];
    const data = form.getValues();

    try {
      await schema.parseAsync(data);
      return true;
    } catch {
      // Trigger form validation to show errors
      await form.trigger();
      return false;
    }
  }

  async function handleNext() {
    const isValid = await validateCurrentStep();
    if (!isValid) return;

    if (currentStep === TOTAL_STEPS) {
      await handleSubmit();
    } else {
      setCurrentStep((prev) => prev + 1);
      await autosave();
    }
  }

  function handleBack() {
    setCurrentStep((prev) => Math.max(1, prev - 1));
  }

  async function handleSubmit() {
    setIsSubmitting(true);
    setError(null);

    const data = form.getValues();
    if (referrer) {
      data.referral_code = refCode || "";
    }

    const result = await submitApplication(data);

    if (result?.error) {
      setError(result.error);
      setIsSubmitting(false);
    }
  }

  function selectReferrer(member: { id: string; displayName: string }) {
    setReferrer(member);
    setSearchQuery("");
    setSearchResults([]);
  }

  function clearReferrer() {
    setReferrer(null);
    form.setValue("referral_code", "");
  }

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-12">
        <p className="text-muted-foreground">Loading your application...</p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-xl space-y-6">
      <WizardProgress currentStep={currentStep} totalSteps={TOTAL_STEPS} saveStatus={saveStatus} />

      {error && (
        <Alert variant="destructive">
          <AlertDescription>{error}</AlertDescription>
        </Alert>
      )}

      <form onSubmit={(e) => e.preventDefault()}>
        {currentStep === 1 && (
          <Step1Contact form={form} referrer={referrer} onClearReferrer={clearReferrer} />
        )}
        {currentStep === 2 && (
          <Step2Connection
            form={form}
            referrer={referrer}
            searchQuery={searchQuery}
            searchResults={searchResults}
            isSearching={isSearching}
            onSearchChange={setSearchQuery}
            onSelectReferrer={selectReferrer}
            onClearReferrer={clearReferrer}
          />
        )}
        {currentStep === 3 && <Step3Logistics form={form} />}
        {currentStep === 4 && <Step4Participation form={form} />}
        {currentStep === 5 && <Step5About form={form} />}

        <WizardNavigation
          currentStep={currentStep}
          totalSteps={TOTAL_STEPS}
          onBack={handleBack}
          onNext={handleNext}
          isSubmitting={isSubmitting}
        />
      </form>
    </div>
  );
}
```

**Step 2: Verify it compiles**

Run: `npx tsc --noEmit`
Expected: No errors

**Step 3: Commit**

```bash
git add src/app/(public)/apply/application-wizard.tsx
git commit -m "feat: add main wizard orchestrator component"
```

---

## Task 12: Update Page to Use Wizard

**Files:**
- Modify: `src/app/(public)/apply/page.tsx`

**Step 1: Update the page**

Replace the entire file with:

```typescript
import { Suspense } from "react";

import { ApplicationWizard } from "./application-wizard";

export default function ApplyPage() {
  return (
    <div className="mx-auto max-w-2xl">
      <div className="mb-8">
        <h1 className="mb-2 font-bold text-3xl">Apply to Waffles & House</h1>
        <p className="text-foreground/80">Join our community for Burning Man 2026</p>
      </div>

      <Suspense fallback={<div className="py-12 text-center text-muted-foreground">Loading...</div>}>
        <ApplicationWizard />
      </Suspense>
    </div>
  );
}
```

**Step 2: Verify build works**

Run: `npm run build`
Expected: Build succeeds

**Step 3: Commit**

```bash
git add src/app/(public)/apply/page.tsx
git commit -m "feat: wire up wizard to apply page"
```

---

## Task 13: Create Component Index Export

**Files:**
- Create: `src/app/(public)/apply/components/index.ts`

**Step 1: Create the barrel export**

```typescript
export { Step1Contact } from "./step-1-contact";
export { Step2Connection } from "./step-2-connection";
export { Step3Logistics } from "./step-3-logistics";
export { Step4Participation } from "./step-4-participation";
export { Step5About } from "./step-5-about";
export { WizardNavigation } from "./wizard-navigation";
export { WizardProgress } from "./wizard-progress";
```

**Step 2: Update wizard imports**

In `application-wizard.tsx`, replace individual imports with:

```typescript
import {
  Step1Contact,
  Step2Connection,
  Step3Logistics,
  Step4Participation,
  Step5About,
  WizardNavigation,
  WizardProgress,
} from "./components";
```

**Step 3: Commit**

```bash
git add src/app/(public)/apply/components/index.ts src/app/(public)/apply/application-wizard.tsx
git commit -m "refactor: add barrel export for wizard components"
```

---

## Task 14: Deploy and Test

**Step 1: Push migration to production**

Run: `supabase db push`
Expected: Migration applies to remote database

**Step 2: Deploy to Vercel**

Run: `git push && vercel --prod`
Expected: Deployment succeeds

**Step 3: Manual testing checklist**

- [ ] Load /apply - wizard shows step 1
- [ ] Fill step 1, click Next - moves to step 2
- [ ] Back button works
- [ ] Progress dots update
- [ ] "Saved" indicator appears after typing
- [ ] First-timer message shows when "No" selected
- [ ] Shelter mates field shows/hides based on shelter type
- [ ] Ticket message shows when "looking" selected
- [ ] Build/strike fields show/hide based on yes/no
- [ ] Final submit works and redirects to /apply/submitted

---

## Summary

**13 tasks** covering:
1. Database migration
2. Schema updates
3. Draft server actions
4. 7 UI components (progress, nav, 5 steps)
5. Main wizard orchestrator
6. Page integration
7. Deployment

**Estimated implementation:** Each task is 2-10 minutes of focused work.
