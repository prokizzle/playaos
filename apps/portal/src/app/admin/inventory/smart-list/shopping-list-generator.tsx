"use client";

import { useEffect, useRef, useState } from "react";

import { logError } from "@playa-os/portal-infra/errors/logger";
import { Check, Copy, Loader2, Sparkles } from "lucide-react";

import { generateShoppingListAction } from "./actions";

interface ShoppingListGeneratorProps {
  items: {
    name: string;
    category: string;
    quantity_needed: number;
    quantity_on_hand: number;
    unit_cost: number | null;
    purchase_url: string | null;
  }[];
  budgetRemaining: number;
}

export function ShoppingListGenerator({ items, budgetRemaining }: ShoppingListGeneratorProps) {
  const [shoppingList, setShoppingList] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [copied, setCopied] = useState(false);
  // Track the "copied" reset timer so we can clear it on unmount and avoid
  // setState-on-unmounted-component warnings if the user navigates fast.
  const copiedTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current);
      }
    };
  }, []);

  async function handleGenerate() {
    if (items.length === 0) return;

    setIsLoading(true);
    setShoppingList(null);

    try {
      const result = await generateShoppingListAction({
        itemsToBuy: items,
        budgetRemaining,
      });

      if (result.success) {
        setShoppingList(result.data);
      } else {
        logError(result.error, { action: "generateShoppingList" });
        setShoppingList(result.error);
      }
    } catch (error) {
      logError(error, { action: "generateShoppingList" });
      setShoppingList("Failed to generate shopping list. Please check that the ANTHROPIC_API_KEY is configured.");
    } finally {
      setIsLoading(false);
    }
  }

  async function handleCopy() {
    if (shoppingList) {
      await navigator.clipboard.writeText(shoppingList);
      setCopied(true);
      if (copiedTimerRef.current !== null) {
        clearTimeout(copiedTimerRef.current);
      }
      copiedTimerRef.current = setTimeout(() => {
        setCopied(false);
        copiedTimerRef.current = null;
      }, 2000);
    }
  }

  if (items.length === 0) {
    return (
      <div className="py-8 text-center text-base-content/60">
        No items need purchasing. Add items to inventory that need to be bought.
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* Summary */}
      <div className="rounded-lg bg-base-200 p-4">
        <h3 className="mb-2 font-medium">Shopping Summary</h3>
        <ul className="space-y-1 text-sm">
          <li>{items.length} items to purchase</li>
          <li>Categories: {[...new Set(items.map((i) => i.category))].join(", ")}</li>
          <li>Budget remaining: ${budgetRemaining.toLocaleString()}</li>
        </ul>
      </div>

      {/* Generate Button */}
      <button type="button" className="btn btn-primary" onClick={handleGenerate} disabled={isLoading}>
        {isLoading ? (
          <>
            <Loader2 className="mr-2 h-4 w-4 animate-spin" />
            Generating...
          </>
        ) : (
          <>
            <Sparkles className="mr-2 h-4 w-4" />
            Generate Smart Shopping List
          </>
        )}
      </button>

      {/* Generated Shopping List */}
      {shoppingList && (
        <div className="relative">
          <div className="absolute top-2 right-2">
            <button
              type="button"
              className="btn btn-ghost btn-sm"
              onClick={handleCopy}
              aria-label={copied ? "Copied" : "Copy shopping list"}
            >
              {copied ? <Check className="h-4 w-4 text-success" /> : <Copy className="h-4 w-4" />}
            </button>
          </div>
          <div className="prose prose-sm max-w-none rounded-lg bg-base-200 p-6">
            <pre className="whitespace-pre-wrap font-sans">{shoppingList}</pre>
          </div>
        </div>
      )}
    </div>
  );
}
