import { CAMP_REQUEST_MAILTO } from "@/lib/camp-request";

/** Empty state for non-staff with no orgs: camps are provisioned by PlayaOS, not self-serve (ADR-135). */
export function CampsProvisionedNotice() {
  return (
    <div className="mx-auto max-w-md py-16 text-center">
      <h2 className="mb-2 font-semibold text-xl">Camps are provisioned by PlayaOS</h2>
      <p className="mb-6 text-base-content/60">
        Self-serve camp sign-up is closed. If you run a camp and want it on PlayaOS, get in touch and we will set it up
        for you. If you were invited to a camp, use the link in your invite to join it.
      </p>
      <a className="link" href={CAMP_REQUEST_MAILTO}>
        Request a camp
      </a>
    </div>
  );
}
