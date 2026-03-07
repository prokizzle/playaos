import { UserProfile } from "@clerk/nextjs";

export default function ConsoleSettingsPage() {
  return (
    <div>
      <h1 className="mb-6 font-bold text-2xl">Account Settings</h1>
      <UserProfile
        appearance={{
          elements: {
            rootBox: "w-full",
            card: "shadow-sm border border-base-300",
          },
        }}
      />
    </div>
  );
}
