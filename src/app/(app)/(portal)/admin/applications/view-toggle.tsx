"use client";

import { useCallback } from "react";

import { useRouter, useSearchParams } from "next/navigation";

import { Kanban, List } from "lucide-react";

interface ViewToggleProps {
  currentView: string;
}

export function ViewToggle({ currentView }: ViewToggleProps) {
  const router = useRouter();
  const searchParams = useSearchParams();

  const setView = useCallback(
    (view: string) => {
      const params = new URLSearchParams(searchParams.toString());
      if (view === "table") {
        params.delete("view");
      } else {
        params.set("view", view);
      }
      router.push(`/admin/applications?${params.toString()}`);
    },
    [router, searchParams],
  );

  return (
    <div className="btn-group">
      <button
        type="button"
        className={`btn btn-sm ${currentView === "table" ? "btn-active" : ""}`}
        onClick={() => setView("table")}
        title="Table view"
      >
        <List className="h-4 w-4" />
      </button>
      <button
        type="button"
        className={`btn btn-sm ${currentView === "kanban" ? "btn-active" : ""}`}
        onClick={() => setView("kanban")}
        title="Kanban view"
      >
        <Kanban className="h-4 w-4" />
      </button>
    </div>
  );
}
