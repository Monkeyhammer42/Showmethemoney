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
    <Collapsible open={open} onOpenChange={setOpen} className={cn("mb-10", className)}>
      <CollapsibleTrigger className="flex w-full items-center justify-between gap-3 rounded-2xl border border-border/80 bg-card/60 px-4 py-3 text-left shadow-sm hover:bg-muted/40 transition-colors sm:px-5 sm:py-4">
        <div className="min-w-0">
          <h2 className="text-xl font-serif font-bold text-foreground leading-tight">{title}</h2>
          {subtitle && <p className="mt-1 text-sm text-muted-foreground max-w-4xl">{subtitle}</p>}
        </div>
        <ChevronDown
          className={cn("h-5 w-5 shrink-0 text-muted-foreground transition-transform", open ? "rotate-180" : "")}
        />
      </CollapsibleTrigger>
      <CollapsibleContent className={cn("data-[state=closed]:animate-accordion-up data-[state=open]:animate-accordion-down overflow-hidden")}>
        <div className={cn("pt-4", contentClassName)}>{children}</div>
      </CollapsibleContent>
    </Collapsible>
  );
}
