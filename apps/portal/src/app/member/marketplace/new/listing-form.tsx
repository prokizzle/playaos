"use client";

import { useState, useTransition } from "react";

import { useRouter } from "next/navigation";

import { Button, Card, Field, Input, Select, Textarea } from "@playaos/ui-kit";

import { createCampListingAction } from "../actions";

const CATEGORIES: { value: string; label: string }[] = [
  { value: "for_sale", label: "For sale" },
  { value: "free", label: "Free" },
  { value: "wanted", label: "Wanted" },
  { value: "services", label: "Services" },
  { value: "gigs", label: "Gigs" },
  { value: "housing", label: "Housing" },
  { value: "lost_found", label: "Lost & found" },
  { value: "rides", label: "Rides" },
  { value: "community", label: "Community" },
  { value: "missed_connections", label: "Missed connections" },
];

export function ListingForm({ defaultReplyEmail }: { defaultReplyEmail: string }) {
  const router = useRouter();
  const [pending, startTransition] = useTransition();
  const [error, setError] = useState<string | null>(null);

  function handleSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const result = await createCampListingAction(formData);
      if (result.success) {
        router.push("/member/marketplace");
        router.refresh();
        return;
      }
      setError(result.error);
    });
  }

  return (
    <Card>
      <form action={handleSubmit} className="space-y-4">
        <Field htmlFor="title" label="Title">
          <Input id="title" name="title" type="text" required maxLength={100} placeholder="What are you offering?" />
        </Field>

        <Field htmlFor="category" label="Category">
          <Select id="category" name="category" required>
            {CATEGORIES.map((c) => (
              <option key={c.value} value={c.value}>
                {c.label}
              </option>
            ))}
          </Select>
        </Field>

        <Field htmlFor="body" label="Description">
          <Textarea id="body" name="body" rows={4} required maxLength={5000} placeholder="Describe your listing…" />
        </Field>

        <div className="grid gap-4 sm:grid-cols-2">
          <Field htmlFor="price" label="Price (USD, optional)">
            <Input id="price" name="price" type="number" min={0} step={1} placeholder="0" />
          </Field>
          <Field htmlFor="location" label="Location (optional)">
            <Input id="location" name="location" type="text" maxLength={200} placeholder="Camp, street, etc." />
          </Field>
        </div>

        <Field htmlFor="replyEmail" label="Reply email">
          <Input id="replyEmail" name="replyEmail" type="email" required defaultValue={defaultReplyEmail} />
        </Field>

        {error && (
          <p role="alert" className="text-error text-sm">
            {error}
          </p>
        )}

        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => router.back()}>
            Cancel
          </Button>
          <Button type="submit" variant="primary" loading={pending}>
            Post listing
          </Button>
        </div>
      </form>
    </Card>
  );
}
