import Link from "next/link";

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto flex h-14 max-w-6xl items-center justify-between px-4">
          <Link href="/" className="font-semibold text-slate-900">
            Local Influence Tracker
          </Link>
          <nav className="flex items-center gap-6 text-sm">
            <Link href="/search" className="text-slate-600 hover:text-slate-900">
              Search
            </Link>
            <Link href="/who-represents-me" className="text-slate-600 hover:text-slate-900">
              Who represents me
            </Link>
            <Link href="/planning" className="text-slate-600 hover:text-slate-900">
              Planning
            </Link>
            <Link href="/graph" className="text-slate-600 hover:text-slate-900">
              Graph
            </Link>
            <Link href="/methodology" className="text-slate-600 hover:text-slate-900">
              Methodology
            </Link>
          </nav>
        </div>
      </header>
      <main className="flex-1">{children}</main>
      <footer className="border-t border-slate-200 bg-slate-50 py-6 text-center text-sm text-slate-500">
        <Link href="/methodology" className="underline hover:text-slate-700">
          How we collect data
        </Link>
        {" · "}
        Data is for transparency only; we do not frame it as wrongdoing.
      </footer>
    </div>
  );
}
