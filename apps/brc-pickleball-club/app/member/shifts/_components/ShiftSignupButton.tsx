"use client";
import { useRouter } from "next/navigation";
import { MemberShiftSignup } from "@playaos/ui-kit/shifts";
import type { BrcShiftSignupState, ShiftReply } from "@/lib/playaos/member-shifts";
import { cancelMemberShiftSignup, loadShiftSignupState, signupForMemberShift } from "../actions";
function unwrap<T>(result: ShiftReply<T>): T {
  if (!result.ok) throw new Error(result.reason);
  return result.value;
}
export function ShiftSignupButton({ state, subjectKey }: { state: BrcShiftSignupState; subjectKey: string }) {
  const router = useRouter();
  return (
    <MemberShiftSignup
      state={state}
      subjectKey={subjectKey}
      actions={{
        signup: async (id) => unwrap(await signupForMemberShift(id)),
        cancel: async (id) => unwrap(await cancelMemberShiftSignup(id)),
      }}
      loadState={async () => unwrap(await loadShiftSignupState(state.shiftId))}
      onRefresh={() => router.refresh()}
    />
  );
}
