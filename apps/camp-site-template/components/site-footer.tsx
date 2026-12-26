export function SiteFooter({ campName }: { campName: string }) {
  return (
    <footer className="border-base-300/70 border-t">
      <div className="mx-auto flex max-w-5xl flex-wrap items-center justify-between gap-2 px-5 py-6 text-sm opacity-70">
        <span>{campName}</span>
        <span>
          Camp management by{" "}
          <a className="link" href="https://playaos.app" rel="noopener">
            PlayaOS
          </a>
        </span>
      </div>
    </footer>
  );
}
