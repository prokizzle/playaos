import { Card } from "@playaos/ui-kit";

/** Shown in place of a feature whose environment variables are not set yet. */
export function ConfigureNotice({ feature, missing }: { feature: string; missing: readonly string[] }) {
  return (
    <Card
      className="border border-warning/40"
      title="Configure your camp"
      subtitle={`${feature} needs these environment variables:`}
    >
      <ul className="list-inside list-disc font-mono text-sm">
        {missing.map((name) => (
          <li key={name}>{name}</li>
        ))}
      </ul>
      <p className="mt-3 text-sm">
        Copy <code>.env.example</code> to <code>.env.local</code> and fill them in. The README explains where each value
        comes from.
      </p>
    </Card>
  );
}

/** Shown when PlayaOS could not answer. Never rendered as an empty list. */
export function UnavailableNotice({ message }: { message: string }) {
  return (
    <div role="alert" className="alert alert-warning">
      <span>{message}</span>
    </div>
  );
}
