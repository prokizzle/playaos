import Link from "next/link";

import { CardSection } from "@playa-os/portal-ui/ui/card-section";
import { UtensilsCrossed } from "lucide-react";

const DIETARY_LABELS: Record<string, string> = {
  vegan: "Vegan",
  vegetarian: "Vegetarian",
  gluten_free: "Gluten-free",
  dairy_free: "Dairy-free",
  nut_allergy: "Nut allergy",
  none: "None",
};

interface Props {
  restrictions: string[];
  otherAllergies: string | null;
  hasEpipen: boolean;
}

/**
 * Renders the member's dietary info as a card, or null when nothing is set.
 * Used on the dashboard when the camp offers meals.
 */
export function DietaryInfo({ restrictions, otherAllergies, hasEpipen }: Props) {
  const hasRestrictions = restrictions.length > 0 && !restrictions.includes("none");
  const hasOther = !!otherAllergies;
  if (!hasRestrictions && !hasOther && !hasEpipen) return null;

  return (
    <CardSection title="Your Dietary Info">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2 text-base-content/60">
          <UtensilsCrossed className="h-4 w-4" />
          <p className="text-sm">The kitchen team uses this to plan meals. Make sure it&apos;s up to date!</p>
        </div>
        <Link href="/member/profile" className="link link-primary text-sm">
          Edit
        </Link>
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {hasRestrictions &&
          restrictions.map((r) => (
            <span key={r} className="badge badge-outline">
              {DIETARY_LABELS[r] || r}
            </span>
          ))}
        {hasOther && <span className="badge badge-warning badge-outline">{otherAllergies}</span>}
        {hasEpipen && <span className="badge badge-error">Carries EpiPen</span>}
      </div>
    </CardSection>
  );
}
