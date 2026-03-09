"use client";

import { type FormEvent, useEffect, useState } from "react";

import Link from "next/link";
import { useRouter } from "next/navigation";

import { useAuth } from "@clerk/nextjs";

import { useWaitlistJoin } from "@/hooks/use-waitlist";

export function WaitlistForm() {
  const { isSignedIn } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState("");
  const { joinWaitlist, status, error } = useWaitlistJoin();

  useEffect(() => {
    if (isSignedIn) {
      router.push("/orgs/new");
    }
  }, [isSignedIn, router]);

  const isLoading = status === "loading" || isSignedIn;
  const isSuccess = status === "success";

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    await joinWaitlist(email);
  };

  if (isSuccess) {
    return (
      <div className="card w-full max-w-md bg-base-100 shadow-xl">
        <div className="card-body items-center text-center">
          <h1 className="mb-2 font-bold text-2xl">You&apos;re on the list!</h1>
          <p className="text-base-content/60 text-sm">
            We&apos;ll email <strong>{email}</strong> when your account is ready.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="card w-full max-w-md bg-base-100 shadow-xl">
      <div className="card-body">
        <h1 className="mb-2 text-center font-bold text-2xl">Join the waitlist</h1>
        <p className="mb-4 text-center text-base-content/60 text-sm">
          We&apos;ll let you know when your spot is ready.
        </p>

        {error && (
          <div className="alert alert-error mb-4">
            <span>{error}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          <fieldset className="fieldset mb-4">
            <label className="fieldset-legend" htmlFor="email">
              Email
            </label>
            <input
              id="email"
              type="email"
              className="input input-bordered w-full"
              placeholder="you@example.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              required
              disabled={isLoading}
            />
          </fieldset>

          <button type="submit" className="btn btn-primary btn-block" disabled={isLoading}>
            {isLoading ? <span className="loading loading-spinner" /> : "Join waitlist"}
          </button>
        </form>

        <p className="mt-4 text-center text-base-content/60 text-sm">
          Already have an account?{" "}
          <Link href="/login" className="link link-primary">
            Sign in
          </Link>
        </p>
      </div>
    </div>
  );
}
