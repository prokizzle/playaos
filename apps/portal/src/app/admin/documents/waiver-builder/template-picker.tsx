"use client";

import { Button } from "@playaos/ui-kit";
import { FileText, Sparkles } from "lucide-react";

import { BLANK_DRAFT } from "./waiver-chat-selectors";
import type { TemplateSummary } from "./waiver-chat-types";

interface TemplatePickerProps {
  templates: TemplateSummary[];
  onSelectTemplate: (slug: string) => void;
  onStartBlank: (blank: typeof BLANK_DRAFT) => void;
}

export function TemplatePicker({ templates, onSelectTemplate, onStartBlank }: TemplatePickerProps) {
  return (
    <div className="space-y-4">
      <h2 className="font-semibold text-lg">Choose a starting template</h2>
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {templates.map((t) => (
          <button
            key={t.slug}
            type="button"
            className="card border border-base-300 bg-base-100 text-left transition-shadow hover:shadow-md"
            onClick={() => onSelectTemplate(t.slug)}
          >
            <div className="card-body gap-2 p-4">
              <div className="flex items-center gap-2">
                <FileText className="h-5 w-5 text-primary" />
                <h3 className="font-semibold">{t.name}</h3>
              </div>
              <p className="text-base-content/60 text-sm">{t.description}</p>
              <span className="badge badge-ghost badge-sm">{t.category.replaceAll("_", " ")}</span>
            </div>
          </button>
        ))}
      </div>

      <Button variant="outline" onClick={() => onStartBlank(BLANK_DRAFT)}>
        <Sparkles className="h-4 w-4" />
        Start from scratch
      </Button>
    </div>
  );
}
