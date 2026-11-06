export default function AdminEventsLoading() {
  return (
    <section aria-busy="true" aria-label="Loading events" className="space-y-6">
      <div className="skeleton h-9 w-56" />
      <div className="skeleton h-40 w-full" />
      <div className="skeleton h-64 w-full" />
    </section>
  );
}
