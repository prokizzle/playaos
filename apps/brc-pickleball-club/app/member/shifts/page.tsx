// app/member/shifts/page.tsx
import { redirect } from "next/navigation";

import { getMemberSession } from "@/lib/playaos/session";
import { playaos } from "@/lib/playaos/client";
import { ShiftSignupButton } from "./_components/ShiftSignupButton";
import { listAll } from "@/lib/playaos/pagination";

export const dynamic = "force-dynamic";

export default async function ShiftsPage() {
  const ctx = await getMemberSession();
  if (!ctx) redirect("/sign-in?return_to=/member/shifts");

  const year = new Date().getFullYear();
  const shifts = await listAll((cursor) => playaos.shifts.list({ year, publishedOnly: true, cursor }));

  return (
    <section className="mx-auto max-w-2xl px-2 py-8">
      <h1 className="font-display text-3xl uppercase tracking-tight text-base-content sm:text-4xl">
        Shifts
      </h1>
      <p className="mt-2 text-base-content/60 text-sm">
        One shift is mandatory during the burn, plus Sunday strike. Build week is optional.
      </p>

      {shifts.length === 0 ? (
        <p className="mt-6 text-base-content/60">No shifts published yet. Check back closer to the burn.</p>
      ) : (
        <div className="mt-6 grid gap-4">
          {shifts.map((shift) => {
            const mySignup = shift.shiftSignups.find(
              (s) => s.userId === ctx.claims.profileId,
            );
            const filled = shift.shiftSignups.length;
            const capacity = shift.maxSlots ?? 0;

            return (
              <div key={shift.id} className="card border border-base-300 bg-base-100">
                <div className="card-body">
                  <div className="flex flex-wrap items-start justify-between gap-3">
                    <div>
                      <h2 className="card-title text-base">
                        {shift.shiftType?.name ?? "Shift"}
                      </h2>
                      <p className="text-sm text-base-content/60">
                        {new Date(shift.shiftDate).toLocaleDateString("en-US", {
                          weekday: "short",
                          month: "short",
                          day: "numeric",
                        })}
                        {shift.startTime && (
                          <>
                            {" · "}
                            {shift.startTime}
                            {shift.endTime ? `–${shift.endTime}` : ""}
                          </>
                        )}
                      </p>
                      {shift.shiftType?.description && (
                        <p className="mt-1 text-sm text-base-content/70">
                          {shift.shiftType.description}
                        </p>
                      )}
                    </div>
                    <ShiftSignupButton
                      shiftId={shift.id}
                      mySignup={mySignup ?? null}
                    />
                  </div>
                  {capacity > 0 && (
                    <progress
                      className="progress progress-primary mt-2 w-full"
                      value={filled}
                      max={capacity}
                    />
                  )}
                  <p className="text-xs text-base-content/40">
                    {filled} of {capacity > 0 ? capacity : "∞"} slots filled
                    {mySignup && " · You're signed up"}
                  </p>
                </div>
              </div>
            );
          })}
        </div>
      )}
    </section>
  );
}
