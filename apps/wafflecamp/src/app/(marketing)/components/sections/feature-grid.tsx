import { Disc3, Heart, Music, Tent, Trophy, Users, Utensils, Zap } from "lucide-react";

import type { FeatureGridSection } from "@/lib/sanity/types";

function getIconForTitle(title: string): React.ComponentType<{ className?: string }> | null {
  const lower = title.toLowerCase();
  if (lower.includes("waffle") || lower.includes("meal") || lower.includes("dinner") || lower.includes("food"))
    return Utensils;
  if (lower.includes("music") || lower.includes("house") || lower.includes("dance") || lower.includes("dj"))
    return Music;
  if (lower.includes("community") || lower.includes("family") || lower.includes("diverse")) return Heart;
  if (lower.includes("camp") || lower.includes("ameniti") || lower.includes("shade") || lower.includes("shower"))
    return Tent;
  if (lower.includes("power") || lower.includes("grid") || lower.includes("electric")) return Zap;
  if (lower.includes("swag") || lower.includes("gift")) return Trophy;
  if (lower.includes("particip") || lower.includes("everyone") || lower.includes("shift")) return Users;
  return Disc3;
}

const DELAY_CLASSES = ["", "marketing-delay-1", "marketing-delay-2", "marketing-delay-3"];

interface FeatureGridProps {
  section: FeatureGridSection;
}

export function FeatureGrid({ section }: FeatureGridProps) {
  return (
    <section className="bg-base-200 px-6 py-20 md:py-32">
      <div className="mx-auto max-w-7xl">
        {section.heading && (
          <h2 className="marketing-fade-up mb-16 text-center font-black text-4xl tracking-tight md:text-5xl">
            {section.heading}
          </h2>
        )}
        <div className="grid gap-6 sm:grid-cols-2 lg:grid-cols-3">
          {section.features.map((feature, i) => {
            const Icon = getIconForTitle(feature.title);
            return (
              <div
                key={feature._key}
                className={`marketing-fade-up group border-2 border-base-300 bg-base-100 p-8 transition-all duration-200 hover:border-primary hover:shadow-[4px_4px_0_0_rgba(0,0,0,1)] ${
                  DELAY_CLASSES[Math.min(i, DELAY_CLASSES.length - 1)]
                }`}
              >
                {Icon && (
                  <div className="mb-5 flex h-12 w-12 items-center justify-center bg-primary transition-colors duration-200 group-hover:bg-secondary group-hover:text-secondary-content">
                    <Icon className="h-6 w-6" />
                  </div>
                )}
                <h3 className="mb-3 font-bold text-xl">{feature.title}</h3>
                <p className="text-base-content/70 leading-relaxed">{feature.description}</p>
              </div>
            );
          })}
        </div>
      </div>
    </section>
  );
}
