import { ThemeModeSelector } from "@/components/theme-mode-selector";

export default function AdminThemeSettingsPage() {
  return (
    <div className="container max-w-2xl py-8">
      <div className="mb-8">
        <h1 className="font-bold text-3xl">Appearance</h1>
        <p className="mt-2 text-base-content/60">Choose how PlayaOS looks to you</p>
      </div>

      <div className="card border border-base-300 bg-base-100 shadow-sm">
        <div className="card-body">
          <h2 className="card-title">Theme Mode</h2>
          <p className="mb-4 text-base-content/60 text-sm">
            Select your preferred color scheme. &ldquo;System&rdquo; follows your device settings.
          </p>
          <ThemeModeSelector />
        </div>
      </div>
    </div>
  );
}
