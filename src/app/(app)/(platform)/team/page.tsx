import { Card } from "@playaos/ui-kit";
import { Users } from "lucide-react";

export default function TeamPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Team</h1>
      <Card className="border border-base-300 shadow-sm" bodyClassName="items-center py-16 text-center">
        <Users className="mb-4 h-12 w-12 text-base-content/30" />
        <h2 className="font-semibold text-lg">Team management coming soon</h2>
        <p className="max-w-sm text-base-content/60">
          Invite collaborators to help manage your camps at the platform level.
        </p>
      </Card>
    </div>
  );
}
