import React, { ReactNode } from "react";
import { SITE_NAME } from "@/lib/site";
import { Link, useLocation } from "wouter";
import { Container } from "../shared";
import { HeaderSearch } from "./HeaderSearch";
import { Scale, BookOpen, Search, Info, MapPin, Network, Bookmark, Star, MessageSquareWarning } from "lucide-react";
import { cn } from "@/lib/utils";
import { useReportIssue } from "@/contexts/ReportIssueContext";

export function SiteHeader() {
  const [location] = useLocation();
  
  const navItems = [
    { href: "/search", label: "Search", icon: Search },
    { href: "/records", label: "Records", icon: BookOpen },
    { href: "/graph-explorer", label: "Graph", icon: Network },
    { href: "/local", label: "Local", icon: MapPin },
    { href: "/my-investigations", label: "My investigations", icon: Bookmark },
    { href: "/my-watchlist", label: "My watchlist", icon: Star },
    { href: "/methodology", label: "Methodology", icon: Scale },
  ];

  return (
    <header className="sticky top-0 z-40 w-full bg-white/90 backdrop-blur-md border-b border-border shadow-sm">
      <Container className="h-16 flex items-center justify-between gap-4 min-h-16">
        <div className="flex items-center gap-8">
          <Link href="/" className="flex items-center gap-2.5 transition-opacity hover:opacity-80">
            <div className="bg-primary text-white p-1.5 rounded-lg">
              <Scale className="w-5 h-5" />
            </div>
            <span className="font-serif font-bold text-lg hidden 2xl:block whitespace-nowrap text-foreground tracking-tight">
              {SITE_NAME}
            </span>
          </Link>
          
          <nav className="hidden md:flex items-center gap-1">
            {navItems.map((item) => (
              <Link 
                key={item.href} 
                href={item.href}
                className={cn(
                  "px-3 py-2 rounded-md text-sm font-medium transition-colors flex items-center gap-1.5",
                  location === item.href || location.startsWith(item.href + '/')
                    ? "bg-primary/5 text-primary"
                    : "text-muted-foreground hover:bg-slate-100 hover:text-foreground"
                )}
              >
                <item.icon className="w-4 h-4" />
                {item.label}
              </Link>
            ))}
          </nav>
        </div>

        <div className="flex-1 flex justify-end items-center gap-2">
          <ReportIssueHeaderButton />
          <HeaderSearch />
        </div>
      </Container>
    </header>
  );
}

function ReportIssueHeaderButton() {
  const { openDialog } = useReportIssue();
  return (
    <button
      type="button"
      onClick={openDialog}
      className="hidden sm:inline-flex items-center gap-1.5 px-3 py-2 rounded-md text-sm font-medium text-muted-foreground hover:bg-slate-100 hover:text-foreground"
    >
      <MessageSquareWarning className="w-4 h-4" />
      Report issue
    </button>
  );
}

export function SiteFooter() {
  const { openDialog } = useReportIssue();
  return (
    <footer className="bg-slate-900 text-slate-300 py-12 mt-auto border-t border-slate-800">
      <Container>
        <div className="grid grid-cols-1 md:grid-cols-4 gap-8">
          <div className="md:col-span-2">
            <Link href="/" className="flex items-center gap-2 mb-4">
              <Scale className="w-6 h-6 text-primary-foreground" />
              <span className="font-serif font-bold text-xl text-white">{SITE_NAME}</span>
            </Link>
            <p className="text-sm text-slate-400 max-w-md leading-relaxed">
              A public-interest transparency tool showing published records that link politicians and organisations. Every item links to its original public source. A link between two entities shows that a record exists; it does not suggest cause or wrongdoing.
            </p>
          </div>
          
          <div>
            <h4 className="text-white font-medium mb-4">Resources</h4>
            <ul className="space-y-2 text-sm">
              <li><Link href="/search" className="hover:text-white transition-colors">Global Search</Link></li>
              <li><Link href="/records" className="hover:text-white transition-colors">Browse Records</Link></li>
              <li><Link href="/graph-explorer" className="hover:text-white transition-colors">Graph Explorer</Link></li>
              <li><Link href="/local" className="hover:text-white transition-colors">Local</Link></li>
              <li><Link href="/local/who-represents-me" className="hover:text-white transition-colors">Who represents me</Link></li>
              <li><Link href="/local/planning" className="hover:text-white transition-colors">Planning</Link></li>
            </ul>
          </div>
          
          <div>
            <h4 className="text-white font-medium mb-4">About</h4>
            <ul className="space-y-2 text-sm">
              <li><Link href="/methodology" className="hover:text-white transition-colors">Methodology</Link></li>
              <li><Link href="/corrections" className="hover:text-white transition-colors">Corrections & Review</Link></li>
              <li>
                <button
                  type="button"
                  onClick={openDialog}
                  className="hover:text-white transition-colors text-left w-full flex items-center gap-1.5"
                >
                  <MessageSquareWarning className="w-3.5 h-3.5" />
                  Report an issue
                </button>
              </li>
              <li><Link href="/admin" className="hover:text-white transition-colors text-slate-400">Admin</Link></li>
            </ul>
          </div>
        </div>
        
        <div className="mt-12 pt-8 border-t border-slate-800 text-xs text-slate-500 flex flex-col md:flex-row justify-between items-center">
          <p>Built with verifiable public records. Every claim must link to a source.</p>
          <div className="mt-4 md:mt-0 flex items-center gap-2">
            <Info className="w-4 h-4" />
            Neutral by design. Never implies wrongdoing.
          </div>
        </div>
      </Container>
    </footer>
  );
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-screen flex flex-col bg-[#F8FAFC]">
      <SiteHeader />
      <main className="flex-grow flex flex-col relative z-0 min-w-0 overflow-x-hidden">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}
