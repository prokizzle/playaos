export default function StudioLayout({ children }: { children: React.ReactNode }) {
  return <div className="h-[calc(100vh-4rem)] w-full">{children}</div>;
}
