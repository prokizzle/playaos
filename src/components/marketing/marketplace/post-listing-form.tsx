"use client";

import { type FormEvent, useState } from "react";

import { MAX_IMAGE_POSITION, type NewListingInput } from "@playaos/api-client";

import { MARKETPLACE_CATEGORIES } from "@/lib/marketplace/categories";

interface PostListingFormProps {
  defaultReplyEmail?: string;
  onSubmit: (input: NewListingInput, images: File[]) => Promise<void>;
}

const fieldClass =
  "w-full rounded-xl border border-[var(--playa-night)]/15 bg-white px-4 py-2.5 text-[var(--playa-night)] focus-visible:outline focus-visible:outline-2 focus-visible:outline-[var(--playa-burnt)]";
const labelClass = "block font-medium text-[var(--playa-night)] text-sm";

export function PostListingForm({ defaultReplyEmail, onSubmit }: PostListingFormProps) {
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    const fd = new FormData(e.currentTarget);
    const priceRaw = String(fd.get("price") ?? "").trim();
    const priceNum = priceRaw ? Number(priceRaw) : Number.NaN;
    const input: NewListingInput = {
      category: String(fd.get("category")),
      title: String(fd.get("title")).trim(),
      body: String(fd.get("body")).trim(),
      replyEmail: String(fd.get("replyEmail")).trim(),
      subcategory: String(fd.get("subcategory") ?? "").trim() || undefined,
      location: String(fd.get("location") ?? "").trim() || undefined,
      // Omit a non-numeric price rather than sending NaN (→ null on the wire).
      price: Number.isFinite(priceNum) ? priceNum : undefined,
    };
    const imageInput = e.currentTarget.elements.namedItem("images") as HTMLInputElement | null;
    const images = Array.from(imageInput?.files ?? [])
      .filter((f) => f.size > 0)
      .slice(0, MAX_IMAGE_POSITION);
    try {
      await onSubmit(input, images);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Something went wrong. Please try again.");
    } finally {
      // Reset on both paths so the button never sticks disabled if a successful
      // submit doesn't immediately unmount the form (e.g. navigation stalls).
      setSubmitting(false);
    }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-5">
      <div>
        <label htmlFor="category" className={labelClass}>
          Category
        </label>
        <select id="category" name="category" required className={`${fieldClass} mt-1`} defaultValue="for_sale">
          {MARKETPLACE_CATEGORIES.map((c) => (
            <option key={c.value} value={c.value}>
              {c.label}
            </option>
          ))}
        </select>
      </div>

      <div>
        <label htmlFor="title" className={labelClass}>
          Title
        </label>
        <input id="title" name="title" required maxLength={100} className={`${fieldClass} mt-1`} />
      </div>

      <div>
        <label htmlFor="body" className={labelClass}>
          Description
        </label>
        <textarea id="body" name="body" required maxLength={5000} rows={6} className={`${fieldClass} mt-1`} />
      </div>

      <div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
        <div>
          <label htmlFor="price" className={labelClass}>
            Price (USD, optional)
          </label>
          <input id="price" name="price" type="number" min={0} step={1} className={`${fieldClass} mt-1`} />
        </div>
        <div>
          <label htmlFor="location" className={labelClass}>
            Location (optional)
          </label>
          <input id="location" name="location" maxLength={200} className={`${fieldClass} mt-1`} />
        </div>
      </div>

      <div>
        <label htmlFor="images" className={labelClass}>
          Photos (optional, up to {MAX_IMAGE_POSITION})
        </label>
        <input
          id="images"
          name="images"
          type="file"
          multiple
          accept="image/*"
          className="mt-1 block w-full text-[var(--playa-night)]/70 text-sm file:mr-3 file:rounded-full file:border-0 file:bg-[var(--playa-burnt)]/12 file:px-4 file:py-1.5 file:font-medium file:text-[var(--playa-burnt-text)]"
        />
      </div>

      <div>
        <label htmlFor="replyEmail" className={labelClass}>
          Reply email
        </label>
        <input
          id="replyEmail"
          name="replyEmail"
          type="email"
          required
          defaultValue={defaultReplyEmail}
          className={`${fieldClass} mt-1`}
        />
        <p className="mt-1 text-[var(--playa-night)]/55 text-xs">Replies are sent here. It's never shown publicly.</p>
      </div>

      {error ? <p className="text-[var(--playa-ember)] text-sm">{error}</p> : null}

      <button
        type="submit"
        disabled={submitting}
        className="rounded-full bg-[var(--playa-burnt)] px-6 py-2.5 font-semibold text-[var(--playa-sand)] transition hover:opacity-90 disabled:opacity-60"
      >
        {submitting ? "Posting…" : "Post listing"}
      </button>
    </form>
  );
}
