"use client";

import { useState } from "react";

import { useRouter } from "next/navigation";

import { createOrg } from "./actions";
import { StepIndicator } from "./step-indicator";

const STEP_LABELS = ["Choose Type", "Name Your Camp", "Invite Team"] as const;

const BASE_DOMAIN = process.env.NEXT_PUBLIC_BASE_DOMAIN ?? "playaos.app";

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
  const [invites, setInvites] = useState<{ email: string; role: "admin" | "super_admin" }[]>([]);
  const [inviteEmail, setInviteEmail] = useState("");
  const [inviteRole, setInviteRole] = useState<"admin" | "super_admin">("admin");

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

  const addInvite = () => {
    if (!inviteEmail || invites.some((i) => i.email === inviteEmail)) return;
    setInvites([...invites, { email: inviteEmail, role: inviteRole }]);
    setInviteEmail("");
  };

  const removeInvite = (email: string) => {
    setInvites(invites.filter((i) => i.email !== email));
  };

  const handleSubmit = async () => {
    setLoading(true);
    setError("");
    const fd = new FormData();
    fd.set("name", name);
    fd.set("slug", slug);
    fd.set("preset", preset);
    if (invites.length > 0) {
      fd.set("invites", JSON.stringify(invites));
    }
    const result = await createOrg(fd);
    setLoading(false);
    if (!result.success) {
      setError(typeof result.error === "string" ? result.error : JSON.stringify(result.error));
      return;
    }
    router.push(`https://${result.slug}.${BASE_DOMAIN}/admin`);
  };

  // Step 1: Preset picker
  if (step === 1)
    return (
      <div className="mx-auto max-w-3xl">
        <StepIndicator steps={STEP_LABELS} currentStep={step} />
        <h1 className="mb-2 font-bold text-3xl">Register your camp</h1>
        <p className="mb-8 text-base-content/60">Choose the type that best fits your organization.</p>
        <div className="mb-8 grid grid-cols-1 gap-4 md:grid-cols-2">
          {PRESETS.map((p) => (
            <button
              key={p.id}
              type="button"
              onClick={() => setPreset(p.id)}
              className={`card cursor-pointer border-2 bg-base-100 p-4 text-left shadow transition ${
                preset === p.id ? "border-primary" : "border-transparent"
              }`}
            >
              <h3 className="font-semibold text-lg">{p.label}</h3>
              <p className="mt-1 text-base-content/60 text-sm">{p.description}</p>
              <div className="mt-3 flex flex-wrap gap-1">
                {p.features.map((f) => (
                  <span key={f} className="badge badge-neutral badge-sm">
                    {f}
                  </span>
                ))}
              </div>
            </button>
          ))}
        </div>
        <button type="button" className="btn btn-primary cursor-pointer" disabled={!preset} onClick={() => setStep(2)}>
          Continue →
        </button>
      </div>
    );

  // Step 2: Name + slug
  if (step === 2)
    return (
      <div className="mx-auto max-w-lg">
        <StepIndicator steps={STEP_LABELS} currentStep={step} />
        <h1 className="mb-8 font-bold text-3xl">Name your camp</h1>
        <fieldset className="fieldset mb-4">
          <label className="fieldset-legend" htmlFor="org-name">
            Camp name
          </label>
          <input
            id="org-name"
            className="input input-bordered w-full"
            value={name}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="Waffles Camp"
          />
        </fieldset>
        <fieldset className="fieldset mb-2">
          <label className="fieldset-legend" htmlFor="org-slug">
            Subdomain
          </label>
          <input
            id="org-slug"
            className="input input-bordered w-full"
            value={slug}
            onChange={(e) => setSlug(e.target.value)}
          />
        </fieldset>
        <p className="mb-8 text-base-content/60 text-sm">
          Your portal:{" "}
          <strong>
            {slug || "yourcamp"}.{BASE_DOMAIN}
          </strong>
        </p>
        <div className="flex gap-2">
          <button type="button" className="btn btn-ghost cursor-pointer" onClick={() => setStep(1)}>
            ← Back
          </button>
          <button
            type="button"
            className="btn btn-primary cursor-pointer"
            disabled={!name || !slug}
            onClick={() => setStep(3)}
          >
            Continue →
          </button>
        </div>
      </div>
    );

  // Step 3: Invite leadership
  return (
    <div className="mx-auto max-w-lg">
      <StepIndicator steps={STEP_LABELS} currentStep={3} />
      <h1 className="mb-2 font-bold text-3xl">Invite your leadership team</h1>
      <p className="mb-6 text-base-content/60">
        Add co-leads and admins. They'll receive an email invitation to join <strong>{name}</strong>. You can always add
        more later.
      </p>

      {/* Add invite form */}
      <div className="mb-4 flex gap-2">
        <input
          type="email"
          className="input input-bordered flex-1"
          placeholder="lead@example.com"
          value={inviteEmail}
          onChange={(e) => setInviteEmail(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter") {
              e.preventDefault();
              addInvite();
            }
          }}
        />
        <select
          className="select select-bordered cursor-pointer"
          value={inviteRole}
          onChange={(e) => setInviteRole(e.target.value as "admin" | "super_admin")}
        >
          <option value="admin">Admin</option>
          <option value="super_admin">Super Admin</option>
        </select>
        <button type="button" className="btn btn-outline cursor-pointer" onClick={addInvite} disabled={!inviteEmail}>
          Add
        </button>
      </div>

      {/* Invite list */}
      {invites.length > 0 && (
        <div className="mb-6 space-y-2">
          {invites.map((invite) => (
            <div key={invite.email} className="flex items-center justify-between rounded-lg bg-base-200 px-3 py-2">
              <div>
                <span className="text-sm">{invite.email}</span>
                <span className="badge badge-ghost badge-sm ml-2">
                  {invite.role === "super_admin" ? "Super Admin" : "Admin"}
                </span>
              </div>
              <button
                type="button"
                className="btn btn-ghost btn-xs cursor-pointer"
                onClick={() => removeInvite(invite.email)}
              >
                Remove
              </button>
            </div>
          ))}
        </div>
      )}

      {/* Summary */}
      <div className="card mb-6 bg-base-200 p-4">
        <p className="text-sm">
          <strong>Camp:</strong> {name}
        </p>
        <p className="text-sm">
          <strong>Portal:</strong> {slug}.{BASE_DOMAIN}
        </p>
        <p className="text-sm">
          <strong>Type:</strong> {PRESETS.find((p) => p.id === preset)?.label}
        </p>
        {invites.length > 0 && (
          <p className="text-sm">
            <strong>Invites:</strong> {invites.length} people
          </p>
        )}
      </div>

      {error && <p className="mb-4 text-error">{error}</p>}
      <div className="flex gap-2">
        <button type="button" className="btn btn-ghost cursor-pointer" onClick={() => setStep(2)}>
          ← Back
        </button>
        <button type="button" className="btn btn-primary cursor-pointer" disabled={loading} onClick={handleSubmit}>
          {loading ? <span className="loading loading-spinner" /> : "Create my camp →"}
        </button>
        {invites.length === 0 && (
          <button
            type="button"
            className="btn btn-ghost cursor-pointer text-base-content/60"
            disabled={loading}
            onClick={handleSubmit}
          >
            Skip for now
          </button>
        )}
      </div>
    </div>
  );
}
