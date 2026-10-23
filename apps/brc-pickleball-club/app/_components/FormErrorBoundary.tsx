"use client";

import { Component, type ReactNode } from "react";

interface Props {
  children: ReactNode;
  fallback?: ReactNode;
}

interface State {
  error: Error | null;
}

export class FormErrorBoundary extends Component<Props, State> {
  constructor(props: Props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  render() {
    if (this.state.error) {
      if (this.props.fallback) return this.props.fallback;

      const isStaleAction =
        this.state.error.message.includes("Failed to find Server Action");

      return (
        <div className="rounded-lg border-2 border-court/30 bg-cream p-8 text-center">
          <h3 className="font-display text-2xl text-court-dark mb-2">
            {isStaleAction
              ? "The site just updated"
              : "Something went wrong"}
          </h3>
          <p className="text-court-dark/80 mb-6">
            {isStaleAction
              ? "A new version was deployed while you were on this page. Refresh to continue."
              : "Refresh the page and try again."}
          </p>
          <button
            onClick={() => window.location.reload()}
            className="inline-flex items-center gap-2 rounded-md bg-sunset px-6 py-3 text-base font-semibold text-cream shadow-sm hover:bg-sunset-hover transition-colors"
          >
            Refresh page
          </button>
        </div>
      );
    }

    return this.props.children;
  }
}
