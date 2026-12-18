import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { ChevronRight, Loader2 } from "lucide-react";
import { fetchConnections, groupHeading, linkGroup, PAGE_SIZE, type ConnectionLink, type ConnectionNode } from "@/lib/connections";
import { LinkFacts, NodeMeta, NodeName, PossibleDuplicateTag } from "./LinkFacts";

/**
 * Explorer tree: every link of one profile, each of which can be opened to show
 * its own links, to any depth. Built from nested lists and disclosure buttons so
 * it works with a keyboard, a screen reader and on a phone.
 */
export function ConnectionTree({ rootKey, rootName }: { rootKey: string; rootName: string }) {
  return (
    <div className="min-w-0">
      <TreeLevel nodeKey={rootKey} nodeName={rootName} ancestors={[rootKey]} depth={1} />
    </div>
  );
}

function TreeLevel({
  nodeKey,
  nodeName,
  ancestors,
  depth,
}: {
  nodeKey: string;
  nodeName: string;
  ancestors: string[];
  depth: number;
}) {
  const [pages, setPages] = React.useState(1);
  const first = useQuery({
    queryKey: ["connections", nodeKey, 0],
    queryFn: () => fetchConnections(nodeKey, 0),
    staleTime: 5 * 60_000,
  });
  const parentKey = ancestors.length > 1 ? ancestors[ancestors.length - 2] : null;

  if (first.isLoading) {
    return (
      <p className="flex items-center gap-2 py-2 text-sm text-[#505a5f]" role="status">
        <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading links of {nodeName}…
      </p>
    );
  }
  if (first.isError) {
    return (
      <p className="py-2 text-sm text-[#942514]" role="alert">
        Could not load the links of {nodeName}. {first.error instanceof Error ? first.error.message : ""}
      </p>
    );
  }
  const total = first.data?.total ?? 0;
  const shownTotal = parentKey ? total - 1 : total;
  if (shownTotal <= 0) {
    return <p className="py-2 text-sm text-[#505a5f]">No other links in the published records.</p>;
  }

  return (
    <div>
      {depth === 1 && (
        <p className="mb-2 text-sm text-[#3f474b]">
          {shownTotal === 1 ? "1 link" : `${shownTotal} links`}, grouped by which way they go, then A to Z. Open any name to see what it is linked to.
        </p>
      )}
      <ul className="space-y-2">
        {Array.from({ length: pages }, (_, i) => (
          <TreePage key={i} viewed={first.data!.node} nodeKey={nodeKey} offset={i * PAGE_SIZE} parentKey={parentKey} ancestors={ancestors} depth={depth} />
        ))}
      </ul>
      {pages * PAGE_SIZE < total && (
        <button type="button" className="btn-bevel mt-2 !py-1 text-sm" onClick={() => setPages((p) => p + 1)}>
          Show {Math.min(PAGE_SIZE, total - pages * PAGE_SIZE)} more of {nodeName}'s links
        </button>
      )}
    </div>
  );
}

function TreePage({
  viewed,
  nodeKey,
  offset,
  parentKey,
  ancestors,
  depth,
}: {
  viewed: ConnectionNode;
  nodeKey: string;
  offset: number;
  parentKey: string | null;
  ancestors: string[];
  depth: number;
}) {
  const q = useQuery({
    queryKey: ["connections", nodeKey, offset],
    queryFn: () => fetchConnections(nodeKey, offset),
    staleTime: 5 * 60_000,
  });
  if (q.isLoading) {
    return (
      <li className="text-sm text-[#505a5f]" role="status">
        Loading more…
      </li>
    );
  }
  if (q.isError || !q.data) {
    return (
      <li className="text-sm text-[#942514]" role="alert">
        Could not load more links.
      </li>
    );
  }
  const links = q.data.links.filter((l) => l.node.key !== parentKey);
  return (
    <>
      {links.map((l, i) => {
        const g = linkGroup(l);
        const head = i === 0 || linkGroup(links[i - 1]) !== g ? groupHeading(g, viewed.name) : null;
        return (
          <React.Fragment key={l.node.key}>
            {head && (
              <li className="list-none pt-2">
                <p className={"font-bold " + (depth === 1 ? "text-base" : "text-sm")}>{head.title}</p>
                <p className="text-xs text-[#505a5f]">{head.help}</p>
              </li>
            )}
            <TreeRow link={l} viewed={viewed} ancestors={ancestors} depth={depth} />
          </React.Fragment>
        );
      })}
    </>
  );
}

function TreeRow({ link, viewed, ancestors, depth }: { link: ConnectionLink; viewed: ConnectionNode; ancestors: string[]; depth: number }) {
  const [open, setOpen] = React.useState(false);
  const childId = React.useId();
  const repeat = ancestors.includes(link.node.key);
  const canOpen = !repeat && link.otherLinks > 0;

  return (
    <li
      className={
        "border bg-white p-3 min-w-0 " +
        (link.inferred ? "border-dashed border-[#6f4d00]" : "border-[#b1b4b6]")
      }
    >
      <div className="flex flex-wrap items-start gap-x-3 gap-y-1">
        <div className="min-w-0 flex-1 basis-56">
          <p className="flex flex-wrap items-baseline gap-x-2">
            <NodeName node={link.node} />
            <NodeMeta node={link.node} />
          </p>
          {link.possibleDuplicates.length > 0 && (
            <p className="mt-1">
              <PossibleDuplicateTag names={link.possibleDuplicates} />
            </p>
          )}
        </div>
        {canOpen && (
          <button
            type="button"
            className="btn-bevel !py-1 text-sm shrink-0"
            aria-expanded={open}
            aria-controls={childId}
            onClick={() => setOpen((o) => !o)}
          >
            <ChevronRight className={"h-4 w-4 transition-transform " + (open ? "rotate-90" : "")} aria-hidden="true" />
            {open ? "Hide" : "Open"} {link.otherLinks} more link{link.otherLinks === 1 ? "" : "s"}
            <span className="sr-only"> of {link.node.name}</span>
          </button>
        )}
      </div>
      <div className="mt-2">
        <LinkFacts step={link} from={viewed} to={link.node} />
      </div>
      {repeat && <p className="mt-1 text-xs text-[#505a5f]">Already shown above in this chain.</p>}
      {canOpen && open && (
        <div
          id={childId}
          className={"mt-3 border-l-4 border-[#1d70b8] " + (depth < 4 ? "pl-3" : "pl-2")}
          role="group"
          aria-label={`Links of ${link.node.name}`}
        >
          <p className="mb-2 text-xs font-bold uppercase tracking-wide text-[#505a5f]">
            Step {depth + 1}: also linked to {link.node.name}
          </p>
          <TreeLevel
            nodeKey={link.node.key}
            nodeName={link.node.name}
            ancestors={[...ancestors, link.node.key]}
            depth={depth + 1}
          />
        </div>
      )}
    </li>
  );
}
