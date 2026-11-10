"use client";

import { type FormEvent, useState } from "react";

import { useRouter } from "next/navigation";

import { Button } from "@playaos/ui-kit";

import { completeOnboarding } from "./actions";

export default function AdminOnboardingPage() {
  const router = useRouter();
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [password, setPassword] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setLoading(true);
    setError(null);

    if (!firstName.trim() || !lastName.trim()) {
      setError("First and last name are required.");
      setLoading(false);
      return;
    }

    if (password.length > 0 && password.length < 8) {
      setError("Password must be at least 8 characters.");
      setLoading(false);
      return;
    }

    const result = await completeOnboarding({
      firstName: firstName.trim(),
      lastName: lastName.trim(),
      password: password || undefined,
    });

    if (!result.success) {
      setError(result.error ?? "Failed to save profile.");
      setLoading(false);
      return;
    }

    router.push("/admin");
    router.refresh();
  }

  return (
    <main className="mx-auto mt-12 max-w-md px-4">
      <h1 className="font-bold text-2xl">Welcome to PlayaOS</h1>
      <p className="mt-2 text-base-content/70">Complete your profile to get started.</p>

      <form onSubmit={handleSubmit} className="mt-6 space-y-4">
        {error && (
          <div className="alert alert-error text-sm">
            <span>{error}</span>
          </div>
        )}

        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="first-name">
            First name
          </label>
          <input
            id="first-name"
            type="text"
            value={firstName}
            onChange={(e) => setFirstName(e.target.value)}
            disabled={loading}
            required
            className="input input-bordered w-full"
          />
        </fieldset>

        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="last-name">
            Last name
          </label>
          <input
            id="last-name"
            type="text"
            value={lastName}
            onChange={(e) => setLastName(e.target.value)}
            disabled={loading}
            required
            className="input input-bordered w-full"
          />
        </fieldset>

        <fieldset className="fieldset">
          <label className="fieldset-legend" htmlFor="password">
            Password <span className="font-normal text-base-content/50">(optional — set now or later)</span>
          </label>
          <input
            id="password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            disabled={loading}
            minLength={8}
            placeholder="At least 8 characters"
            className="input input-bordered w-full"
          />
        </fieldset>

        <Button type="submit" variant="primary" className="w-full" loading={loading}>
          {loading ? "Saving..." : "Complete Setup"}
        </Button>
      </form>
    </main>
  );
}
