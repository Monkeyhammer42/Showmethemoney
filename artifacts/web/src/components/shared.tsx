import React, { ReactNode } from "react";
import { Link } from "wouter";
import { cn } from "@/lib/utils";
import {
  formatReviewStatusLabel,
  formatRecordTypeLabel,
  formatDate,
  formatDirectnessLabel,
  formatMoney,
  extractAmountFromText,
} from "@/lib/format";
import { getEntityRouteFromParts, getSourceRoute, getRecordRoute, getOrganisationRoute } from "@/lib/routes";
import { ExternalLink, ShieldCheck, ShieldAlert, FileText, ChevronRight } from "lucide-react";

// Layout components
export function Container({ children, className }: { children: ReactNode; className?: string }) {
  return (
    <div className={cn("w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 min-w-0", className)}>
      {children}
    </div>
  );
}

// UI Blocks
export function Card({
  children,
  className,
  onClick,
}: {
  children: ReactNode;
  className?: string;
  onClick?: () => void;
}) {
  return (
    <div
      className={cn("bg-card border border-[#8f9bae] border-t-[3px] border-t-[#0a4fc4] rounded-md shadow-sm overflow-hidden", className)}
      onClick={onClick}
      onKeyDown={
        onClick
          ? (e) => {
              if (e.key === "Enter" || e.key === " ") {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
      role={onClick ? "button" : undefined}
      tabIndex={onClick ? 0 : undefined}
    >
      {children}
    </div>
  );
}

export function SectionHeading({ children, className }: { children: ReactNode; className?: string }) {
  return <h2 className={cn("text-2xl font-serif font-bold text-foreground mb-4", className)}>{children}</h2>;
}

/**
 * A 2000s-desktop style "window": blue title bar + white body.
 * The title is a real heading so screen-reader users can jump between windows.
 */
export function Window({
  title,
  icon,
  children,
  className,
  bodyClassName,
  headingLevel = 2,
  actions,
  id,
}: {
  title: ReactNode;
  icon?: ReactNode;
  children: ReactNode;
  className?: string;
  bodyClassName?: string;
  headingLevel?: 2 | 3;
  actions?: ReactNode;
  id?: string;
}) {
  const Heading = headingLevel === 3 ? "h3" : "h2";
  return (
    <section id={id} className={cn("win scroll-mt-28", className)} aria-labelledby={id ? `${id}-title` : undefined}>
      <div className="win-titlebar">
        {icon && <span aria-hidden="true" className="inline-flex">{icon}</span>}
        <Heading id={id ? `${id}-title` : undefined} className="flex-1 min-w-0">{title}</Heading>
        {actions}
      </div>
      <div className={cn("win-body", bodyClassName)}>{children}</div>
    </section>
  );
}

export function PageIntro({ title, description }: { title: ReactNode; description?: ReactNode }) {
  return (
    <div className="mb-8">
      <h1 className="text-4xl md:text-5xl font-serif font-bold text-foreground">{title}</h1>
      {description && <p className="mt-4 text-lg text-[#3f474b] max-w-3xl leading-relaxed">{description}</p>}
    </div>
  );
}

// Data Display
export function Badge({ 
  children, 
  variant = "default",
  className,
  title,
}: { 
  children: ReactNode; 
  variant?: "default" | "outline" | "success" | "warning" | "danger" | "neutral";
  className?: string;
  /** Native tooltip (evidence / helper text). */
  title?: string;
}) {
  const variants = {
    default: "bg-[#d2e2f1] text-[#0c2d4a] border border-[#9cbbd8]",
    outline: "border border-[#505a5f] text-foreground bg-white",
    success: "bg-[#cce2d8] text-[#005a30] border border-[#9fc8b4]",
    warning: "bg-[#fff7bf] text-[#594d00] border border-[#e0cf5c]",
    danger: "bg-[#f4cdc6] text-[#942514] border border-[#e0a59a]",
    neutral: "bg-[#eeefef] text-[#383f43] border border-[#c4c8ca]",
  };
  
  return (
    <span
      title={title}
      className={cn("inline-flex items-center px-2 py-0.5 rounded-sm text-xs font-bold", variants[variant], className)}
    >
      {children}
    </span>
  );
}

export function ReviewStatusBadge({ status, className }: { status: string; className?: string }) {
  let variant: "neutral" | "success" | "warning" | "danger" = "neutral";
  let Icon = ShieldAlert;
  
  switch (status.toLowerCase()) {
    case "human_checked":
    case "corrected":
      variant = "success";
      Icon = ShieldCheck;
      break;
    case "disputed":
      variant = "warning";
      break;
    case "unreviewed":
    case "auto_ingested":
    default:
      variant = "neutral";
      Icon = FileText;
      break;
  }
  
  return (
    <Badge variant={variant} className={cn("gap-1", className)}>
      <Icon className="w-3 h-3" />
      {formatReviewStatusLabel(status)}
    </Badge>
  );
}

export function KeyValueList({ items }: { items: { label: string; value: ReactNode; fullWidth?: boolean }[] }) {
  return (
    <dl className="grid grid-cols-1 md:grid-cols-2 gap-x-6 gap-y-4">
      {items.map((item, i) => (
        <div key={i} className={cn(item.fullWidth && "md:col-span-2")}>
          <dt className="text-sm font-medium text-muted-foreground">{item.label}</dt>
          <dd className="mt-1 text-base text-foreground break-words">{item.value || "—"}</dd>
        </div>
      ))}
    </dl>
  );
}

export function EntityCard({ 
  name, 
  subtitle, 
  entityType, 
  slug, 
  className,
  badge,
}: { 
  name: string; 
  subtitle?: string | null; 
  entityType: string; 
  slug: string;
  className?: string;
  /** Shown instead of the entity type, e.g. "Individual donor". */
  badge?: string;
}) {
  return (
    <Link href={getEntityRouteFromParts(entityType, slug)} className={cn("block card-hover", className)}>
      <Card className="p-5 h-full flex flex-col justify-between">
        <div>
          <Badge variant="outline" className="mb-3 uppercase tracking-wider text-[10px]">{badge ?? entityType}</Badge>
          <h3 className="text-lg font-bold text-foreground leading-tight">{name}</h3>
          {subtitle && <p className="mt-2 text-sm text-muted-foreground">{subtitle}</p>}
        </div>
        <div className="mt-4 flex items-center text-sm font-medium text-primary">
          View Profile <ChevronRight className="w-4 h-4 ml-1" />
        </div>
      </Card>
    </Link>
  );
}

export function SourceLink({ id, name, externalUrl }: { id: number; name: string; externalUrl?: string | null }) {
  return (
    <div className="inline-flex items-center gap-2">
      <Link href={getSourceRoute(id)} className="text-primary hover:underline font-medium inline-flex items-center">
        <FileText className="w-4 h-4 mr-1.5" />
        {name}
      </Link>
      {externalUrl && (
        <a href={externalUrl} target="_blank" rel="noopener noreferrer" className="text-muted-foreground hover:text-foreground" title="View original source">
          <ExternalLink className="w-4 h-4" />
        </a>
      )}
    </div>
  );
}

export function TagStrip({ tags }: { tags: string[] }) {
  return (
    <div className="flex flex-wrap gap-2">
      {tags.filter(Boolean).map((tag, i) => (
        <Badge key={i} variant="outline" className="bg-white">{tag}</Badge>
      ))}
    </div>
  );
}

export function EmptyState({ title, description, icon: Icon }: { title: string; description?: string; icon?: React.ElementType }) {
  return (
    <div className="text-center py-12 px-4 rounded-xl border border-dashed border-border bg-slate-50/50">
      {Icon && <Icon className="mx-auto h-12 w-12 text-muted-foreground/50 mb-4" />}
      <h3 className="text-lg font-medium text-foreground">{title}</h3>
      {description && <p className="mt-2 text-sm text-muted-foreground max-w-md mx-auto">{description}</p>}
    </div>
  );
}

type TimelineRecord = {
  id: number;
  title: string;
  recordType: string;
  date?: string | null;
  reviewStatus: string;
  directness: string;
  amount?: string | null;
  interestDescription?: string | null; // for client-side amount extraction fallback
  sourceId: number;
  sourceName: string;
  organisationId?: number | null;
  organisationName?: string | null;
  organisationSlug?: string | null;
  interestType?: string | null;
};

function getEvidenceBandForRecord(record: TimelineRecord): "High" | "Medium" | "Low" {
  const rs = record.reviewStatus.toLowerCase();
  if (record.directness !== "direct") return "Low";
  if (rs === "human_checked" || rs === "corrected") return "High";
  if (rs === "auto_ingested") return "Medium";
  if (rs === "unreviewed") return "Medium";
  if (rs === "disputed") return "Low";
  return "Low";
}

export function TimelineList({ records }: { records: TimelineRecord[] }) {
  if (!records || records.length === 0) {
    return <EmptyState title="No records found" description="There are no public records associated with this profile yet." />;
  }
  
  return (
    <div className="space-y-4">
      {records.map((record) => (
        <Card key={record.id} className="p-5 flex flex-col sm:flex-row sm:items-start gap-4 hover:border-border transition-colors">
          <div className="sm:w-32 shrink-0 pt-1">
            <div className="text-sm font-medium text-foreground">{formatDate(record.date)}</div>
            <div className="text-xs text-muted-foreground mt-1">{formatRecordTypeLabel(record.recordType)}</div>
          </div>
          
          <div className="flex-grow">
            <h4 className="text-base font-medium text-foreground">
              <Link href={getRecordRoute(record.id)} className="hover:text-primary hover:underline">
                {record.title}
              </Link>
            </h4>
            
            {(() => {
              const amt = record.amount ?? (record.interestDescription && extractAmountFromText(record.interestDescription));
              return amt ? <div className="mt-2 text-lg font-semibold text-emerald-700">{formatMoney(amt)}</div> : null;
            })()}

            {record.organisationSlug && record.organisationName && (
              <div className="mt-2 text-sm text-foreground">
                <span className="text-muted-foreground">
                  {record.recordType === "interest" &&
                  (record.interestType?.toLowerCase().includes("sharehold") ?? false)
                    ? "Company: "
                    : "Organisation: "}
                </span>
                <Link
                  href={getOrganisationRoute(record.organisationSlug)}
                  className="font-medium text-primary hover:underline"
                >
                  {record.organisationName}
                </Link>
              </div>
            )}
            
            <div className="mt-3 flex flex-wrap gap-2 items-center">
              <ReviewStatusBadge status={record.reviewStatus} />
              {record.directness === 'inferred' && (
                <Badge variant="warning">Inferred Link</Badge>
              )}
              {(() => {
                const band = getEvidenceBandForRecord(record);
                const variant = band === "High" ? "success" : band === "Medium" ? "warning" : "neutral";
                return (
                  <Badge
                    variant={variant}
                    title="Evidence density estimate (computed from directness + review status). Not a legal finding."
                  >
                    Evidence: {band}
                  </Badge>
                );
              })()}
            </div>
          </div>
          
          <div className="sm:text-right shrink-0 pt-1">
            <SourceLink id={record.sourceId} name={record.sourceName} />
          </div>
        </Card>
      ))}
    </div>
  );
}

export function ProfileHeader({ 
  title, 
  subtitle, 
  tags, 
  stats 
}: { 
  title: string; 
  subtitle?: string | null; 
  tags?: string[];
  stats?: { label: string; value: string | number }[];
}) {
  return (
    <div className="bg-white border-b-4 border-[#0a4fc4] py-8 mb-8">
      <Container>
        <div className="flex flex-col lg:flex-row lg:items-start justify-between gap-6 min-w-0">
          <div className="min-w-0 flex-1">
            <h1 className="text-3xl sm:text-4xl md:text-5xl font-serif font-bold text-foreground break-words">{title}</h1>
            {subtitle && <p className="mt-3 text-lg sm:text-xl text-[#3f474b] break-words">{subtitle}</p>}
            {tags && tags.length > 0 && (
              <div className="mt-5">
                <TagStrip tags={tags} />
              </div>
            )}
          </div>
          
          {stats && stats.length > 0 && (
            <dl className="grid grid-cols-2 gap-x-6 gap-y-4 lg:max-w-[50%] bg-[#f7f6f0] p-4 rounded-md border border-[#8f9bae]">
              {stats.map((stat, i) => (
                <div key={i} className="min-w-0 flex flex-col-reverse justify-end">
                  <dt className="text-xs uppercase tracking-wider text-[#3f474b] mt-1 font-bold">{stat.label}</dt>
                  <dd className="text-2xl sm:text-3xl font-bold text-[#0b0c0c] break-words">{stat.value}</dd>
                </div>
              ))}
            </dl>
          )}
        </div>
      </Container>
    </div>
  );
}
