import * as React from "react";
import { Sparkles, BookOpen } from "lucide-react";
import { cn } from "@/lib/utils";

/**
 * Wraps analytics / dense UI with warm framing + mandatory plain-English copy.
 */
export function SupportiveSection({
  kicker,
  title,
  whyWeShowThis,
  howToRead,
  footnote,
  children,
  className,
  variant = "warm",
}: {
  kicker?: string;
  title: string;
  whyWeShowThis: string;
  howToRead?: string;
  footnote?: string;
  children: React.ReactNode;
  className?: string;
  variant?: "warm" | "calm" | "vivid";
}) {
  const shell =
    variant === "vivid"
      ? "border-violet-200/80 bg-gradient-to-br from-violet-50/90 via-background to-cyan-50/40 dark:from-violet-950/40 dark:via-background dark:to-cyan-950/20 dark:border-violet-800/50"
      : variant === "calm"
        ? "border-sky-100 bg-gradient-to-br from-sky-50/50 to-transparent dark:border-sky-900/40 dark:from-sky-950/25"
        : "border-amber-100/90 bg-gradient-to-br from-amber-50/60 via-orange-50/20 to-transparent dark:border-amber-900/35 dark:from-amber-950/25 dark:via-orange-950/10";

  const iconClass =
    variant === "vivid"
      ? "text-violet-600 dark:text-violet-400"
      : variant === "calm"
        ? "text-sky-600 dark:text-sky-400"
        : "text-amber-600 dark:text-amber-400";

  return (
    <section
      className={cn(
        "rounded-2xl border-2 p-5 sm:p-6 shadow-sm",
        shell,
        className,
      )}
    >
      <div className="flex gap-3 sm:gap-4">
        <div
          className={cn(
            "flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-background/80 shadow-inner",
            iconClass,
          )}
        >
          <Sparkles className="h-5 w-5" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          {kicker && (
            <p className="text-[11px] font-bold uppercase tracking-widest text-muted-foreground">{kicker}</p>
          )}
          <h3 className="mt-0.5 text-base sm:text-lg font-bold text-foreground leading-snug">{title}</h3>
          <p className="mt-3 text-sm leading-relaxed text-foreground/85">{whyWeShowThis}</p>
          {howToRead && (
            <div className="mt-4 flex gap-2 rounded-xl border border-primary/15 bg-primary/5 px-3 py-3 dark:bg-primary/10">
              <BookOpen className="h-4 w-4 shrink-0 text-primary mt-0.5" aria-hidden />
              <p className="text-sm leading-relaxed text-foreground/90">
                <span className="font-semibold text-primary">How to read this: </span>
                {howToRead}
              </p>
            </div>
          )}
        </div>
      </div>
      <div className="mt-5 sm:mt-6 pl-0 sm:pl-[3.25rem]">{children}</div>
      {footnote && (
        <p className="mt-4 text-xs leading-relaxed text-muted-foreground border-t border-border/50 pt-4 sm:ml-[3.25rem]">
          {footnote}
        </p>
      )}
    </section>
  );
}

/** Inline helper for a single stat line + long label */
export function ExplainedStat({
  label,
  value,
  explanation,
}: {
  label: string;
  value: React.ReactNode;
  explanation: string;
}) {
  return (
    <div className="rounded-xl border border-border/60 bg-card/80 p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums text-foreground">{value}</div>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">{explanation}</p>
    </div>
  );
}
