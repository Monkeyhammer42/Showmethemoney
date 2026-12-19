import { Link } from "wouter";
import { getRecordRoute } from "@/lib/routes";
import { ArrowRight, Minus } from "lucide-react";
import { formatAmount, formatDates, recordWord, type ConnectionStep, type ConnectionNode, type ConnectionFlow, nodeHref, TYPE_LABEL, basisText } from "@/lib/connections";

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

/** One flow as a sentence: "BPI gave gifts or hospitality to Alex Sobel · 2 records · £4,332". */
export function FlowSentence({ flow, from, to }: { flow: ConnectionFlow; from: ConnectionNode; to: ConnectionNode }) {
  const amount = formatAmount(flow.amount);
  const extra = [recordWord(flow.count), amount ? `total stated ${amount}` : null].filter(Boolean).join(" · ");
  if (flow.direction === "none" || !flow.verb) {
    return (
      <li className="flex gap-2 break-words">
        <Minus className="mt-0.5 h-4 w-4 shrink-0 text-[#505a5f]" aria-hidden="true" />
        <span>
          <span className="text-[#505a5f]">Named together: </span>
          {flow.label} <span className="text-[#505a5f]">({extra})</span>
        </span>
      </li>
    );
  }
  const [a, b] = flow.direction === "out" ? [from, to] : [to, from];
  return (
    <li className="flex gap-2 break-words">
      <ArrowRight className="mt-0.5 h-4 w-4 shrink-0 text-[#1d70b8]" aria-hidden="true" />
      <span>
        <strong>{a.name}</strong> {flow.verb} <strong>{b.name}</strong> <span className="text-[#505a5f]">({extra})</span>
      </span>
    </li>
  );
}

/**
 * The facts behind one link: which way it goes, what kind of record, how many, amount, dates, source, record links.
 * from/to are the two names, so each kind of link can be written as a sentence.
 */
export function LinkFacts({
  step,
  compact = false,
  from,
  to,
}: {
  step: ConnectionStep;
  compact?: boolean;
  from?: ConnectionNode;
  to?: ConnectionNode;
}) {
  const amount = formatAmount(step.amount);
  const dates = formatDates(step.firstDate, step.lastDate);
  const extra = step.recordCount - step.recordIds.length;
  return (
    <div className="text-sm text-[#0b0c0c] space-y-1 min-w-0">
      {from && to && step.flows?.length ? (
        <>
          <ul className="space-y-1">
            {step.flows.map((f) => (
              <FlowSentence key={`${f.direction}|${f.label}`} flow={f} from={from} to={to} />
            ))}
          </ul>
          {step.inferred && (
            <p>
              <InferredTag />
            </p>
          )}
        </>
      ) : (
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
      )}
      <p className="break-words text-[#3f474b]">
        {(from && to && step.flows?.length ? [dates] : [recordWord(step.recordCount), amount ? `total stated ${amount}` : null, dates])
          .filter(Boolean)
          .join(" · ")}
      </p>
      <p className="break-words text-xs text-[#505a5f]">
        <span className="font-bold">How we know: </span>
        {basisText(step)}
        {!compact && step.sources.length > 0 ? ` Source: ${step.sources.join(", ")}.` : ""}
      </p>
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
