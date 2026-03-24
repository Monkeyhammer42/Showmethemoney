import React, { ReactNode } from "react";
import { Link, useLocation } from "wouter";
import { Container } from "../shared";
import { cn } from "@/lib/utils";
import { ListTodo, History, ClipboardList, ArrowLeft, ShieldCheck, Activity, FilePlus2 } from "lucide-react";

const nav = [
  { href: "/admin/quality", label: "Quality dashboard", icon: Activity },
  { href: "/admin/watchlist", label: "Watchlist", icon: ListTodo },
  { href: "/admin/ingestion", label: "Ingestion history", icon: History },
  { href: "/admin/review", label: "Review queue", icon: ClipboardList },
  { href: "/admin/record/new", label: "New record", icon: FilePlus2 },
  { href: "/admin/verification", label: "Verification & cleanup", icon: ShieldCheck },
];

export function AdminLayout({ children }: { children: ReactNode }) {
  const [location] = useLocation();

  return (
    <div className="min-h-screen bg-slate-50">
      <div className="border-b border-border bg-white">
        <Container className="py-4">
          <div className="flex items-center gap-4">
            <Link
              href="/"
              className="text-sm font-medium text-muted-foreground hover:text-foreground flex items-center gap-1"
            >
              <ArrowLeft className="w-4 h-4" /> Back to site
            </Link>
            <span className="text-slate-300">|</span>
            <h1 className="text-lg font-semibold text-foreground">Admin</h1>
          </div>
        </Container>
      </div>
      <Container className="py-8">
        <div className="flex flex-col md:flex-row gap-8">
          <aside className="md:w-56 shrink-0">
            <nav className="space-y-1">
              {nav.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className={cn(
                    "flex items-center gap-2 px-3 py-2 rounded-lg text-sm font-medium transition-colors",
                    location === item.href
                      ? "bg-primary text-primary-foreground"
                      : "text-muted-foreground hover:bg-slate-200 hover:text-foreground"
                  )}
                >
                  <item.icon className="w-4 h-4" />
                  {item.label}
                </Link>
              ))}
            </nav>
          </aside>
          <main className="flex-1 min-w-0">{children}</main>
        </div>
      </Container>
    </div>
  );
}
