import { Link } from "wouter";
import { getRecordRoute } from "@/lib/routes";
import { formatAmount, formatDates, recordWord, type ConnectionStep, type ConnectionNode, nodeHref, TYPE_LABEL } from "@/lib/connections";

/** "Inferred" tag: the link rests on a name match or similar, not on an official identifier. */
export function InferredTag() {
  return (
    <span
      className="inline-block border border-dashed border-[#6f4d00] bg-[#fff7e0] px-1.5 py-0.5 text-xs font-bold text-[#6f4d00]"
      title="Matched by name only. Not confirmed by an official identifier."
    >
      Inferred
    </span>
  );
}

export function PossibleDuplicateTag({ names }: { names: string[] }) {
  if (!names.length) return null;
  return (
    <span className="inline-block border border-[#505a5f] bg-white px-1.5 py-0.5 text-xs text-[#3f474b]">
      Possibly the same as {names.slice(0, 2).join(", ")}
      {names.length > 2 ? ` and ${names.length - 2} more` : ""} (not confirmed)
    </span>
  );
}

/** Name, with a link to its profile when it has one. */
export function NodeName({ node, className }: { node: ConnectionNode; className?: string }) {
  const href = nodeHref(node);
  return href ? (
    <Link href={href} className={className ?? "link font-bold break-words"}>
      {node.name}
    </Link>
  ) : (
    <span className={className ?? "font-bold break-words"}>{node.name}</span>
  );
}

export function NodeMeta({ node }: { node: ConnectionNode }) {
  return (
    <span className="text-xs text-[#505a5f] break-words">
      {TYPE_LABEL[node.type]}
      {node.subtitle ? ` · ${node.subtitle}` : ""}
    </span>
  );
}

/** The facts behind one link: what kind of record, how many, amount, dates, source, record links. */
export function LinkFacts({ step, compact = false }: { step: ConnectionStep; compact?: boolean }) {
  const amount = formatAmount(step.amount);
  const dates = formatDates(step.firstDate, step.lastDate);
  const extra = step.recordCount - step.recordIds.length;
  return (
    <div className="text-sm text-[#0b0c0c] space-y-1 min-w-0">
      <p className="break-words">
        <span className="text-[#505a5f]">Linked by: </span>
        {step.how.join(", ")}
        {step.inferred && (
          <>
            {" "}
            <InferredTag />
          </>
        )}
      </p>
      <p className="break-words text-[#3f474b]">
        {[recordWord(step.recordCount), amount ? `total stated ${amount}` : null, dates]
          .filter(Boolean)
          .join(" · ")}
      </p>
      {!compact && step.sources.length > 0 && (
        <p className="break-words text-xs text-[#505a5f]">Source: {step.sources.join(", ")}</p>
      )}
      {step.recordIds.length > 0 && (
        <p className="flex flex-wrap gap-x-3 gap-y-1 text-xs">
          {step.recordIds.map((id) => (
            <Link key={id} href={getRecordRoute(id)} className="link inline-block py-1">
              Record {id}
            </Link>
          ))}
          {extra > 0 && <span className="py-1 text-[#505a5f]">and {extra} more on the profile</span>}
        </p>
      )}
    </div>
  );
}
