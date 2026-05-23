"use client";

import { useState } from "react";

import { getCampFeatures } from "@playa-os/portal-data/config/camp";
import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  HelpCircle,
  Lightbulb,
  MessageSquare,
  Target,
  Users,
} from "lucide-react";

/**
 * Interview Instructions Panel
 *
 * Collapsible panel with interview script, checklist, and red flags for admins.
 * Based on "Acculturation Intro Calls" documentation from NotebookLM.
 */
export function InterviewInstructionsPanel() {
  const [isExpanded, setIsExpanded] = useState(false);
  const { offersMeals } = getCampFeatures();

  return (
    <div className="rounded-lg border border-base-300 bg-base-100 shadow-sm">
      <button
        type="button"
        onClick={() => setIsExpanded(!isExpanded)}
        className="flex w-full items-center justify-between p-4 transition-colors hover:bg-base-200"
      >
        <div className="flex items-center gap-2">
          <MessageSquare className="h-5 w-5 text-primary" />
          <span className="font-semibold text-base-content">Interview Guide</span>
        </div>
        {isExpanded ? (
          <ChevronUp className="h-4 w-4 text-base-content/60" />
        ) : (
          <ChevronDown className="h-4 w-4 text-base-content/60" />
        )}
      </button>

      {isExpanded && (
        <div className="space-y-6 border-base-300 border-t p-4">
          {/* Interviewer Mindset */}
          <section>
            <h3 className="mb-2 flex items-center gap-2 font-medium text-base-content">
              <Users className="h-4 w-4" />
              Interviewer Mindset
            </h3>
            <div className="space-y-2 text-base-content/80 text-sm">
              <p>
                <strong>Goal:</strong> Put a face to the name and ensure they&apos;re a culture fit, not a
                &quot;customer.&quot;
              </p>
              <p>
                <strong>Your vibe:</strong> Warm, approachable, grounded, but excited. You are the face of W&H.
              </p>
              <p>
                <strong>The pitch:</strong> We&apos;re a &quot;dusty family&quot; — go on adventures together and stay
                connected year-round. Highly organized so everyone can ENJOY vs. stress.
              </p>
            </div>
          </section>

          {/* Interview Questions */}
          <section>
            <h3 className="mb-2 flex items-center gap-2 font-medium text-base-content">
              <HelpCircle className="h-4 w-4" />
              Interview Questions
            </h3>
            <div className="space-y-4">
              {/* Part A: Vibe Check */}
              <div className="rounded-lg bg-base-200 p-3">
                <h4 className="mb-2 font-medium text-sm">Part A: The Vibe Check</h4>
                <ul className="space-y-2 text-sm">
                  <li>
                    <strong>&quot;What are you hoping for from this year&apos;s burn?&quot;</strong>
                    <p className="mt-1 text-base-content/60 text-xs">
                      Reveals values. Sell elements that align with their goals and what they want to contribute.
                    </p>
                  </li>
                  <li>
                    <strong>&quot;What is your history with Burning Man or similar festivals?&quot;</strong>
                    <p className="mt-1 text-base-content/60 text-xs">
                      Assess if they&apos;re a &quot;fish out of water&quot; or high-maintenance.
                    </p>
                  </li>
                </ul>
              </div>

              {/* Part B: Hard Requirements */}
              <div className="rounded-lg bg-base-200 p-3">
                <h4 className="mb-2 font-medium text-sm">Part B: Hard Requirements (Confirm Agreement)</h4>
                <ul className="space-y-2 text-sm">
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-success" />
                    <span>
                      <strong>Shifts:</strong>{" "}
                      {offersMeals
                        ? "1 kitchen shift (3 hrs) + 1 Dinner shift (Cooking OR Serving/Cleaning)"
                        : "Complete your required camp shifts (see camp manual)."}
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-success" />
                    <span>
                      <strong>Strike:</strong> Everyone must pitch in during strike week
                    </span>
                  </li>
                  <li className="flex items-start gap-2">
                    <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-success" />
                    <span>
                      <strong>Camp events (e.g. Friday):</strong> Participation as required by camp
                    </span>
                  </li>
                  {offersMeals && (
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 flex-shrink-0 text-success" />
                      <span>
                        <strong>Fancy Camp Dinner (Thursday):</strong> Community event
                      </span>
                    </li>
                  )}
                </ul>
              </div>

              {/* Part C: Financials */}
              <div className="rounded-lg bg-base-200 p-3">
                <h4 className="mb-2 font-medium text-sm">Part C: Financials & Housing</h4>
                <ul className="space-y-2 text-sm">
                  <li>
                    <strong>Dues:</strong> Sliding scale (Base ~$1,000). Covers power, portos, showers
                    {offersMeals ? ", meals," : ""} shipping containers.
                  </li>
                  <li className="rounded border border-warning/30 bg-warning/10 p-2">
                    <strong>
                      <Target className="mr-1 inline h-4 w-4" />
                      Don&apos;t forget the donation ask:
                    </strong>
                    <p className="mt-1 text-xs">
                      &quot;We ARE looking for donations for our main tent ($17k total). If you or anyone you know might
                      want to donate, please let us know.&quot;
                    </p>
                  </li>
                  <li>
                    <strong>RV Fees (if applicable):</strong>
                    <ul className="mt-1 ml-4 list-disc text-base-content/70 text-xs">
                      <li>30 Amp: $1,500</li>
                      <li>50 Amp: $2,000 (advise against, but works if necessary)</li>
                      <li>Fee is per RV, includes power + 3 water refills + 3 black water removals</li>
                    </ul>
                  </li>
                </ul>
              </div>
            </div>
          </section>

          {/* Red Flags */}
          <section>
            <h3 className="mb-2 flex items-center gap-2 font-medium text-base-content text-error">
              <AlertTriangle className="h-4 w-4" />
              Red Flags & Vetting
            </h3>
            <div className="space-y-3">
              <div className="rounded-lg border border-error/30 bg-error/10 p-3">
                <h4 className="font-medium text-error text-sm">Virgin Burner Rule</h4>
                <p className="mt-1 text-sm">
                  We <strong>RARELY</strong> take virgins unless they:
                </p>
                <ul className="mt-1 ml-4 list-disc text-sm">
                  <li>Have friends in camp who can vouch for them</li>
                  <li>Are bringing a seasoned burner to look out for them</li>
                </ul>
                <p className="mt-2 text-base-content/60 text-xs">
                  Solo virgin with no guide = high liability risk. If accepted, they must attend mandatory virgin burner
                  zoom call.
                </p>
              </div>

              <div className="rounded-lg border border-warning/30 bg-warning/10 p-3">
                <h4 className="font-medium text-sm text-warning">Signs of Unpreparedness</h4>
                <ul className="mt-1 ml-4 list-disc text-sm">
                  <li>Never camped or done festivals</li>
                  <li>Unclear about physical conditions</li>
                  <li>Treating camp as a service they&apos;re paying for (&quot;customer&quot; mindset)</li>
                </ul>
              </div>
            </div>
          </section>

          {/* Post-Interview Actions */}
          <section>
            <h3 className="mb-2 font-medium text-base-content">Post-Interview Workflow</h3>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-lg border border-success/30 bg-success/10 p-3">
                <h4 className="font-medium text-sm text-success">If You LIKE Them</h4>
                <ol className="mt-1 ml-4 list-decimal text-sm">
                  <li>Click &quot;Approve Application&quot;</li>
                  <li>System sends welcome email with Givebutter link</li>
                  <li>They get access to camp resources</li>
                </ol>
              </div>

              <div className="rounded-lg border border-error/30 bg-error/10 p-3">
                <h4 className="font-medium text-error text-sm">If You DON&apos;T Like Them</h4>
                <p className="mt-1 text-sm">
                  <strong>Never reject on the call!</strong>
                </p>
                <ol className="mt-1 ml-4 list-decimal text-sm">
                  <li>Say &quot;We will have someone reach out&quot;</li>
                  <li>Add a note with your concerns</li>
                  <li>Flag to a camp lead for follow-up or rejection</li>
                </ol>
              </div>
            </div>
          </section>

          {/* Pro Tips */}
          <section className="rounded-lg border border-info/30 bg-info/10 p-3">
            <h4 className="flex items-center gap-1 font-medium text-info text-sm">
              <Lightbulb className="h-4 w-4" /> Pro Tips
            </h4>
            <ul className="mt-1 ml-4 list-disc text-sm">
              <li>
                <strong>Don&apos;t know an answer?</strong> Don&apos;t guess! Say you&apos;ll get back to them.
              </li>
              <li>
                <strong>Take notes during the call</strong> — use the &quot;Add Note&quot; button below after.
              </li>
              <li>
                <strong>Historical rejections:</strong> &quot;Unsure,&quot; &quot;Unlikely,&quot; or simply &quot;We are
                full.&quot;
              </li>
            </ul>
          </section>
        </div>
      )}
    </div>
  );
}
