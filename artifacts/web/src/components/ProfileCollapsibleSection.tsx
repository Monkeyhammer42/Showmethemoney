import * as React from "react";
import { ChevronDown } from "lucide-react";
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from "@/components/ui/collapsible";
import { cn } from "@/lib/utils";

type Props = {
  title: string;
  subtitle?: string;
  defaultOpen?: boolean;
  className?: string;
  contentClassName?: string;
  children: React.ReactNode;
};

/**
 * Collapsible section for profile pages (same interaction pattern as graph card-tree layers).
 */
export function ProfileCollapsibleSection({
  title,
  subtitle,
  defaultOpen = true,
  className,
  contentClassName,
  children,
}: Props) {
  const [open, setOpen] = React.useState(defaultOpen);

  return (
    <Collapsible open={open} onOpenChange={setOpen} className={cn("mb-8 win", className)}>
      {/* Heading wraps the button so it stays a real heading for screen readers (accordion pattern). */}
      <h2 className="m-0">
        <CollapsibleTrigger className="win-titlebar w-full justify-between text-left text-base sm:text-lg cursor-pointer hover:brightness-110">
          <span className="min-w-0">{title}</span>
          <span className="inline-flex items-center gap-1 text-xs font-normal bg-white/15 border border-white/50 rounded-[3px] px-2 py-0.5">
            {open ? "Hide" : "Show"}
            <ChevronDown aria-hidden="true" className={cn("h-4 w-4 shrink-0 transition-transform", open ? "rotate-180" : "")} />
          </span>
        </CollapsibleTrigger>
      </h2>
      {subtitle && <p className="px-4 sm:px-5 pt-3 text-sm text-[#3f474b] max-w-4xl">{subtitle}</p>}
      <CollapsibleContent className={cn("data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down overflow-hidden")}>
        <div className={cn("p-4 sm:p-5", contentClassName)}>{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
