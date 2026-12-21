import React, { ReactNode } from "react";
import { DataFreshness } from "@/components/DataFreshness";
import { SITE_NAME } from "@/lib/site";
import { Link, useLocation } from "wouter";
import { Container } from "../shared";
import { HeaderSearch } from "./HeaderSearch";
import { Scale, BookOpen, Search, Info, MapPin, Network, Bookmark, Star, MessageSquareWarning, Menu, X, Hexagon, Landmark, ListChecks, Factory, Briefcase, Lightbulb, BarChart3, Vote, ChevronDown, CopyCheck } from "lucide-react";
import { cn } from "@/lib/utils";
import { useReportIssue } from "@/contexts/ReportIssueContext";

/** Each page's tab title follows its main heading, e.g. "Sir Keir Starmer – UK Political Interests Tracker". */
function usePageTitle() {
  const [location] = useLocation();
  React.useEffect(() => {
    const set = () => {
      const h1 = document.querySelector("main h1, h1");
      const text = h1?.textContent?.replace(/\s+/g, " ").trim();
      const next = text && text !== SITE_NAME ? `${text} – ${SITE_NAME}` : SITE_NAME;
      if (document.title !== next) document.title = next;
    };
    set();
    const mo = new MutationObserver(set);
    mo.observe(document.body, { childList: true, subtree: true, characterData: true });
    return () => mo.disconnect();
  }, [location]);
}

export function SiteHeader() {
  const [location] = useLocation();
  usePageTitle();
  
  const navItems = [
    { href: "/search", label: "Search", icon: Search, main: true },
    { href: "/records", label: "Records", icon: BookOpen, main: true },
    { href: "/connections", label: "Connections", icon: Network, main: true },
    { href: "/cross-checks", label: "Cross-checks", icon: ListChecks, main: true },
    { href: "/map", label: "Map", icon: Hexagon, main: true },
    { href: "/departments", label: "Departments", icon: Landmark, main: false },
    { href: "/industries", label: "Industries", icon: Factory, main: false },
    { href: "/second-jobs", label: "Second jobs", icon: Briefcase, main: false },
    { href: "/suggested-links", label: "Suggested links", icon: Lightbulb, main: false },
    { href: "/money-over-time", label: "Money over time", icon: BarChart3, main: false },
    { href: "/votes", label: "Votes and links", icon: Vote, main: false },
    { href: "/duplicate-checks", label: "Duplicate checks", icon: CopyCheck, main: false },
    { href: "/local", label: "Local", icon: MapPin, main: true },
    { href: "/my-investigations", label: "My investigations", icon: Bookmark, main: false },
    { href: "/my-watchlist", label: "My watchlist", icon: Star, main: false },
    { href: "/methodology", label: "Methodology", icon: Scale, main: true },
  ];

  const isCurrent = (href: string) => location === href || location.startsWith(href + "/");
  const [menuOpen, setMenuOpen] = React.useState(false);
  const [moreOpen, setMoreOpen] = React.useState(false);
  React.useEffect(() => {
    setMenuOpen(false);
    setMoreOpen(false);
  }, [location]);
  const more = navItems.filter((i) => !i.main);
  const moreCurrent = more.some((i) => isCurrent(i.href));
  const linkCls = (current: boolean) =>
    cn(
      "inline-flex items-center gap-1.5 px-3 py-1.5 rounded-[3px] text-sm font-bold text-[#0b0c0c] border no-underline",
      current
        ? "bg-[#d8d4c4] border-[#7f7b6d] shadow-[inset_1px_1px_2px_rgba(0,0,0,.3)]"
        : "border-transparent hover:border-[#7a5a00] hover:bg-gradient-to-b hover:from-[#fff8e0] hover:to-[#fbe7b0]",
    );

  return (
    <header className="w-full">
      {/* Top bar: black, bold site name (GOV.UK-style). Deliberately no crown or government branding. */}
      <div className="bg-[#0b0c0c] text-white border-b-[6px] border-[#0a4fc4]">
        <Container className="min-h-[60px] py-2 flex flex-wrap items-center justify-between gap-3">
          <Link href="/" className="site-logo flex items-center gap-2.5 text-white no-underline hover:underline underline-offset-4">
            <span aria-hidden="true" className="inline-flex items-center justify-center w-8 h-8 rounded-[3px] bg-gradient-to-b from-[#3d86ee] to-[#0a4fc4] border border-white/60 shadow-[inset_1px_1px_0_rgba(255,255,255,.45)]">
              <Scale className="w-5 h-5 text-white" />
            </span>
            <span className="font-bold text-lg sm:text-xl whitespace-nowrap">{SITE_NAME}</span>
          </Link>
          <div className="flex items-center gap-2 w-full sm:w-auto">
            <ReportIssueHeaderButton />
            <HeaderSearch />
          </div>
        </Container>
      </div>

      {/* Phase banner: makes clear this is an independent site */}
      <div className="bg-white border-b border-[#b1b4b6]">
        <Container className="py-2 text-sm flex flex-wrap items-center gap-x-3 gap-y-1">
          <strong className="tag">Independent</strong>
          <span>
            This is not a government website. Records come from official public registers and each one links to its source.{" "}
            <Link href="/methodology" className="link">How this site works</Link>
          </span>
        </Container>
      </div>

      {/* Toolbar navigation with a classic desktop feel */}
      <nav aria-label="Main" className="bg-gradient-to-b from-[#f7f6f0] to-[#e3e0d2] border-b border-[#a9a496] shadow-[inset_0_1px_0_#fff]">
        <Container className="py-1.5">
          <button
            type="button"
            className="md:hidden btn-bevel my-0.5"
            aria-expanded={menuOpen}
            aria-controls="main-nav-list"
            onClick={() => setMenuOpen((o) => !o)}
          >
            {menuOpen ? <X className="w-4 h-4" aria-hidden="true" /> : <Menu className="w-4 h-4" aria-hidden="true" />}
            Menu
          </button>
          {/* Phone: every page in one list. */}
          <ul id="main-nav-list" className={cn("md:hidden", menuOpen ? "flex flex-col items-stretch mt-1" : "hidden")}>
            {navItems.map((item) => (
              <li key={item.href}>
                <Link href={item.href} aria-current={isCurrent(item.href) ? "page" : undefined} className={linkCls(isCurrent(item.href))}>
                  <item.icon className="w-4 h-4" aria-hidden="true" />
                  {item.label}
                </Link>
              </li>
            ))}
          </ul>
          {/* Larger screens: the main pages in one row, the rest under "More". */}
          <ul className="hidden md:flex flex-wrap items-center gap-1">
            {navItems
              .filter((i) => i.main)
              .map((item) => (
                <li key={item.href}>
                  <Link href={item.href} aria-current={isCurrent(item.href) ? "page" : undefined} className={linkCls(isCurrent(item.href))}>
                    <item.icon className="w-4 h-4" aria-hidden="true" />
                    {item.label}
                  </Link>
                </li>
              ))}
            <li
              className="relative"
              onBlur={(e) => {
                if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setMoreOpen(false);
              }}
              onKeyDown={(e) => {
                if (e.key === "Escape" && moreOpen) {
                  setMoreOpen(false);
                  (e.currentTarget.querySelector("button") as HTMLButtonElement | null)?.focus();
                }
              }}
            >
              <button
                type="button"
                aria-expanded={moreOpen}
                aria-controls="main-nav-more"
                onClick={() => setMoreOpen((o) => !o)}
                className={cn(linkCls(moreCurrent), "cursor-pointer")}
              >
                More
                <ChevronDown className={cn("w-4 h-4 transition-transform", moreOpen && "rotate-180")} aria-hidden="true" />
                {moreCurrent ? <span className="sr-only"> (current page is in this list)</span> : null}
              </button>
              <ul
                id="main-nav-more"
                hidden={!moreOpen}
                className="absolute right-0 z-30 mt-1 min-w-[14rem] border border-[#7f7b6d] bg-[#f7f6f0] p-1 shadow-lg"
              >
                {more.map((item) => (
                  <li key={item.href}>
                    <Link href={item.href} aria-current={isCurrent(item.href) ? "page" : undefined} className={cn(linkCls(isCurrent(item.href)), "flex w-full")}>
                      <item.icon className="w-4 h-4" aria-hidden="true" />
                      {item.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </li>
          </ul>
        </Container>
      </nav>
    </header>
  );
}

function ReportIssueHeaderButton() {
  const { openDialog } = useReportIssue();
  return (
    <button
      type="button"
      onClick={openDialog}
      className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-[3px] text-sm font-bold whitespace-nowrap text-white underline underline-offset-4 hover:decoration-[3px]"
    >
      <MessageSquareWarning className="w-4 h-4" aria-hidden="true" />
      Report issue
    </button>
  );
}

export function SiteFooter() {
  const { openDialog } = useReportIssue();
  const linkCls = "text-[#0b0c0c] underline underline-offset-2 hover:decoration-[3px]";
  return (
    <footer className="mt-auto bg-[#ece9d8] border-t-[6px] border-[#0a4fc4] text-[#0b0c0c] py-10">
      <Container>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="md:col-span-2">
            <p className="font-bold text-xl mb-3">{SITE_NAME}</p>
            <p className="text-sm max-w-md leading-relaxed">
              An independent transparency tool showing published records that link politicians and organisations. Every item links to its original public source. A link between two entities shows that a record exists; it does not suggest cause or wrongdoing.
            </p>
            <p className="text-sm max-w-md leading-relaxed mt-3">This is not a government website.</p>
          </div>

          <div>
            <h2 className="font-bold text-base mb-3">Explore</h2>
            <ul className="space-y-2 text-sm">
              <li><Link href="/search" className={linkCls}>Search</Link></li>
              <li><Link href="/records" className={linkCls}>Browse records</Link></li>
              <li><Link href="/whats-new" className={linkCls}>What&apos;s new</Link></li>
              <li><Link href="/local/who-represents-me" className={linkCls}>Find your MP</Link></li>
              <li><Link href="/connections" className={linkCls}>Connections</Link></li>
              <li><Link href="/map" className={linkCls}>Map</Link></li>
              <li><Link href="/departments" className={linkCls}>Departments</Link></li>
              <li><Link href="/cross-checks" className={linkCls}>Cross-checks</Link></li>
              <li><Link href="/industries" className={linkCls}>Industries</Link></li>
              <li><Link href="/second-jobs" className={linkCls}>Second jobs</Link></li>
              <li><Link href="/suggested-links" className={linkCls}>Suggested links</Link></li>
              <li><Link href="/money-over-time" className={linkCls}>Money over time</Link></li>
              <li><Link href="/votes" className={linkCls}>Votes and links</Link></li>
              <li><Link href="/local" className={linkCls}>Local</Link></li>
            </ul>
          </div>

          <div>
            <h2 className="font-bold text-base mb-3">About</h2>
            <ul className="space-y-2 text-sm">
              <li><Link href="/methodology" className={linkCls}>Methodology</Link></li>
              <li><Link href="/corrections" className={linkCls}>Corrections and review</Link></li>
              <li><Link href="/duplicate-checks" className={linkCls}>Duplicate checks</Link></li>
              <li><Link href="/coverage" className={linkCls}>What's covered</Link></li>
              <li>
                <button type="button" onClick={openDialog} className={cn(linkCls, "text-left min-h-[24px]")}>
                  Report an issue
                </button>
              </li>
            </ul>
          </div>
        </div>

        <div className="mt-8">
          <DataFreshness compact />
        </div>

        <div className="mt-6 pt-6 border-t border-[#b1b4b6] text-sm flex flex-col md:flex-row justify-between gap-3">
          <p>Built from verifiable public records. Every item links to a source.</p>
          <p className="flex items-center gap-2">
            <Info className="w-4 h-4" aria-hidden="true" />
            Neutral by design: links show records exist, not cause or wrongdoing.
          </p>
        </div>
      </Container>
    </footer>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col bg-background">
      <a
        href="#main-content"
        className="sr-only-focusable absolute left-2 top-2 z-50 px-3 py-2 bg-[#ffdd00] text-[#0b0c0c] font-bold underline"
      >
        Skip to main content
      </a>
      <SiteHeader />
      <main id="main-content" tabIndex={-1} className="flex-grow flex flex-col relative z-0 min-w-0 overflow-x-hidden focus:outline-none">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
