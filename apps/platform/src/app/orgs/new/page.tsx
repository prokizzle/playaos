"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { BASE_DOMAIN } from "@playa-os/shared";
import { Badge, Button, Card, Field, Input, PageHeader, StepIndicator } from "@playaos/ui-kit";

import { createOrg } from "./actions";

const STEP_LABELS = ["Choose Type", "Name Your Camp", "Review"] as const;

const PRESETS = [
  {
    id: "theme_camp",
    label: "Burning Man Theme Camp",
    description: "Applications, shelters, shifts, kitchen, payments",
    features: ["Applications", "Shelters", "Shifts", "Kitchen", "Documents", "Payments"],
  },
  {
    id: "art_car",
    label: "Art Car Collective",
    description: "Vehicle registration, crew management, shifts",
    features: ["Vehicle Registration", "Crew Management", "Shifts", "Payments"],
  },
  {
    id: "mutant_vehicle",
    label: "Mutant Vehicle",
    description: "Vehicle registration, crew management",
    features: ["Vehicle Registration", "Crew Management", "Shifts"],
  },
  {
    id: "festival_camp",
    label: "Festival Camp",
    description: "Applications, shelters, shifts, payments",
    features: ["Applications", "Shelters", "Shifts", "Payments", "Documents"],
  },
  {
    id: "regional_camp",
    label: "Regional Burn Camp",
    description: "Like a BM camp without SAP and caravans",
    features: ["Applications", "Shelters", "Shifts", "Kitchen", "Payments", "Documents"],
  },
  {
    id: "membership",
    label: "Membership Only",
    description: "Just member management and dues",
    features: ["Members", "Payments", "Communication"],
  },
  {
    id: "nonprofit",
    label: "Nonprofit",
    description: "Events, applications, shifts, dues, and budget without camp logistics",
    features: ["Applications", "Shifts", "Payments", "Documents", "Tasks", "Budget"],
  },
  {
    id: "operations",
    label: "Operations",
    description: "Shifts, tasks, inventory, and budget",
    features: ["Shifts", "Tasks", "Inventory", "Budget"],
  },
  {
    id: "lite",
    label: "Lite",
    description: "Membership, dues, and basic communication",
    features: ["Members", "Payments", "Communication"],
  },
  {
    id: "other",
    label: "Other",
    description: "Customize your feature set",
    features: ["Shelters", "Shifts", "Payments", "Documents"],
  },
] as const;

export default function NewOrgPage() {
  const router = useRouter();
  const [step, setStep] = useState(1);
  const [preset, setPreset] = useState<string>("");
  const [name, setName] = useState("");
  const [slug, setSlug] = useState("");
  const [error, setError] = useState<string>("");
  const [loading, setLoading] = useState(false);

  // Auto-generate slug from name
  const handleNameChange = (v: string) => {
    setName(v);
    setSlug(
      v
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, ""),
    );
  };

  const handleSubmit = async () => {
    setLoading(true);
    setError("");
    try {
      const fd = new FormData();
      fd.set("name", name);
      fd.set("slug", slug);
      fd.set("preset", preset);
      const result = await createOrg(fd);
      if (!result.success) {
        setError(typeof result.error === "string" ? result.error : JSON.stringify(result.error));
        return;
      }
      router.push(`https://${result.slug}.${BASE_DOMAIN}/admin`);
    } finally {
      setLoading(false);
    }
  };

  // Step 1: Preset picker
  if (step === 1)
    return (
      <div className="mx-auto max-w-3xl">
        <StepIndicator steps={STEP_LABELS} currentStep={step} />
        <PageHeader
          title="Register your camp"
          subtitle="Choose the type that best fits your organization."
          className="mb-8"
        />
        <div className="mb-8 grid grid-cols-1 gap-4 md:grid-cols-2">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={`rounded-lg border-2 bg-base-100 p-4 text-left shadow transition ${
                preset === p.id ? "border-primary" : "border-transparent"
              }`}
            >
              <h3 className="font-semibold text-lg">{p.label}</h3>
              <p className="mt-1 text-base-content/60 text-sm">{p.description}</p>
              <div className="mt-3 flex flex-wrap gap-1">
                {p.features.map((f) => (
                  <Badge key={f} tone="neutral" size="sm">
                    {f}
                  </Badge>
                ))}
              </div>
            </button>
          ))}
        </div>
        <Button className="cursor-pointer" disabled={!preset} onClick={() => setStep(2)}>
          Continue →
        </Button>
      </div>
    );

  // Step 2: Name + slug
  if (step === 2)
    return (
      <div className="mx-auto max-w-lg">
        <StepIndicator steps={STEP_LABELS} currentStep={step} />
        <PageHeader title="Name your camp" className="mb-8" />
        <Field htmlFor="org-name" label="Camp name" className="mb-4">
          <Input
            id="org-name"
            className="w-full"
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="My Camp"
          />
        </Field>
        <Field htmlFor="org-slug" label="Subdomain" className="mb-2">
          <Input id="org-slug" className="w-full" value={slug} onChange={(e) => setSlug(e.target.value)} />
        </Field>
        <p className="mb-8 text-base-content/60 text-sm">
          Your portal:{" "}
          <strong>
            {slug || "yourcamp"}.{BASE_DOMAIN}
          </strong>
        </p>
        <div className="flex gap-2">
          <Button variant="ghost" className="cursor-pointer" onClick={() => setStep(1)}>
            ← Back
          </Button>
          <Button className="cursor-pointer" disabled={!name || !slug} onClick={() => setStep(3)}>
            Continue →
          </Button>
        </div>
      </div>
    );

  // Step 3: Invite leadership
  return (
    <div className="mx-auto max-w-lg">
      <StepIndicator steps={STEP_LABELS} currentStep={3} />
      <PageHeader
        title="Review your camp"
        subtitle="Confirm the details before creating your platform organization."
        className="mb-6"
      />

      {/* Summary */}
      <Card className="mb-6 bg-base-200 shadow-none" bodyClassName="p-4">
        <p className="text-sm">
          <strong>Camp:</strong> {name}
        </p>
        <p className="text-sm">
          <strong>Portal:</strong> {slug}.{BASE_DOMAIN}
        </p>
        <p className="text-sm">
          <strong>Type:</strong> {PRESETS.find((p) => p.id === preset)?.label}
        </p>
      </Card>

      {error && <p className="mb-4 text-error">{error}</p>}
      <div className="flex gap-2">
        <Button variant="ghost" className="cursor-pointer" onClick={() => setStep(2)}>
          ← Back
        </Button>
        <Button
          className="cursor-pointer"
          loading={loading}
          loadingLabel={<span className="loading loading-spinner" />}
          onClick={handleSubmit}
        >
          Create my camp →
        </Button>
      </div>
    </div>
  );
}
