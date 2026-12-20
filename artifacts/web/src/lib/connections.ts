import { shortDate } from "@/lib/format";
// Shared types and helpers for the connections views (tree, path finder, picture).
// All data comes from /api/connections/*.
import { getEntityRoute } from "@/lib/routes";

export type ConnectionNodeType = "person" | "organisation" | "appg" | "officer";

export type ConnectionNode = {
  key: string;
  type: ConnectionNodeType;
  id: string;
  name: string;
  slug: string | null;
  subtitle: string | null;
};

/** One kind of link and which way it goes, relative to the name being viewed ("out" = from it). */
export type ConnectionFlow = {
  direction: "out" | "in" | "none";
  label: string;
  verb: string | null;
  count: number;
  amount: number | null;
};

export type ConnectionStep = {
  flows?: ConnectionFlow[];
  how: string[];
  recordCount: number;
  amount: number | null;
  firstDate: string | null;
  lastDate: string | null;
  recordIds: number[];
  sources: string[];
  inferred: boolean;
};

export type ConnectionLink = ConnectionStep & {
  node: ConnectionNode;
  otherLinks: number;
  possibleDuplicates: string[];
};

export type ConnectionsResponse = {
  node: ConnectionNode;
  total: number;
  groups?: { in: number; out: number; both: number; none: number };
  links: ConnectionLink[];
  possibleDuplicates: string[];
};

export type ChainsResponse = {
  from: string;
  to: string;
  truncated: boolean;
  /** True when meetings matched by name only were left out and would have added chains. */
  leftOutMeetingMatches?: boolean;
  chains: { nodes: ConnectionNode[]; steps: ConnectionStep[]; inferred: boolean }[];
};

export const PAGE_SIZE = 50;

async function getJson<T>(url: string): Promise<T> {
  const res = await fetch(url);
  if (!res.ok) {
    let msg = res.statusText;
    try {
      const body = await res.json();
      msg = body?.error ?? msg;
    } catch {
      /* not JSON */
    }
    throw new Error(msg || "Could not load connections");
  }
  return res.json() as Promise<T>;
}

/** key is "person:12" style; the API also accepts slugs after the colon. */
export function fetchConnections(key: string, offset = 0, limit = PAGE_SIZE) {
  const [type, ...rest] = key.split(":");
  const id = rest.join(":");
  return getJson<ConnectionsResponse>(
    `/api/connections/${encodeURIComponent(type)}/${encodeURIComponent(id)}?limit=${limit}&offset=${offset}`,
  );
}

/** Links with the most records first (for drawings with room for only a few names). */
export function fetchBusiestConnections(key: string, limit = 60) {
  const [type, ...rest] = key.split(":");
  return getJson<ConnectionsResponse>(
    `/api/connections/${encodeURIComponent(type)}/${encodeURIComponent(rest.join(":"))}?limit=${limit}&offset=0&sort=records`,
  );
}

/** Every direct link between any two of these names; each link is described from the "from" name. */
export function fetchLinksBetween(keys: string[]) {
  return getJson<{ links: { from: string; to: string; link: ConnectionLink }[] }>(
    `/api/connections/between?keys=${encodeURIComponent(keys.join(","))}`,
  );
}

export function fetchChains(from: string, to: string, maxSteps: number, includeInferred: boolean, includeMeetingMatches = false, noParties = false) {
  const q = new URLSearchParams({
    from,
    to,
    maxSteps: String(maxSteps),
    noParties: noParties ? "true" : "false",
    includeInferred: includeInferred ? "true" : "false",
    includeMeetingMatches: includeInferred && includeMeetingMatches ? "true" : "false",
  });
  return getJson<ChainsResponse>(`/api/connections/chains?${q}`);
}

export function searchConnectionNodes(q: string) {
  return getJson<{ results: ConnectionNode[] }>(`/api/connections/search?q=${encodeURIComponent(q)}`);
}

export function nodeHref(node: ConnectionNode): string | null {
  if (node.type === "officer" || !node.slug) return null;
  return getEntityRoute(node.type, node.slug);
}

export const TYPE_LABEL: Record<ConnectionNodeType, string> = {
  person: "Person",
  organisation: "Organisation",
  appg: "APPG",
  officer: "Company officer",
};

const gbp = new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP", maximumFractionDigits: 0 });

export function formatAmount(n: number | null): string | null {
  return n == null ? null : gbp.format(n);
}

function fmtDate(d: string): string {
  const dt = new Date(d);
  if (Number.isNaN(dt.getTime())) return d;
  return shortDate(dt);
}

export function formatDates(first: string | null, last: string | null): string | null {
  if (!first && !last) return null;
  if (!first || !last || first === last) return `occurred on ${fmtDate((first ?? last)!)}`;
  return `occurred between ${fmtDate(first)} and ${fmtDate(last)}`;
}

export function recordWord(n: number) {
  return n === 1 ? "1 record" : `${n} records`;
}

export type LinkGroup = "in" | "out" | "both" | "none";

export function linkGroup(l: Pick<ConnectionStep, "flows">): LinkGroup {
  const f = l.flows ?? [];
  const i = f.some((x) => x.direction === "in");
  const o = f.some((x) => x.direction === "out");
  return i && o ? "both" : i ? "in" : o ? "out" : "none";
}

/** Headings for each group of links, in plain words. */
export function groupHeading(g: LinkGroup, name: string): { title: string; help: string } {
  switch (g) {
    case "in":
      return { title: `Going to ${name}`, help: `These gave money, gifts or support to ${name}, or hold shares or a role in it.` };
    case "out":
      return { title: `Going from ${name}`, help: `${name} gave money, gifts or support to these, or holds shares or a role in them.` };
    case "both":
      return { title: "Both ways", help: `Records go in both directions between ${name} and these.` };
    default:
      return { title: "Other links (no direction)", help: "Named together on a record, a meeting, or possibly the same person." };
  }
}

export type TimelineEvent = {
  recordId: number;
  date: string | null;
  label: string;
  title: string;
  direction: "out" | "in" | "none";
  verb: string | null;
  other: ConnectionNode;
  amount: number | null;
  inferred: boolean;
  source: string | null;
};

export function fetchTimeline(key: string, withKey?: string | null) {
  const q = new URLSearchParams({ key });
  if (withKey) q.set("with", withKey);
  return getJson<{ node: ConnectionNode; events: TimelineEvent[]; truncated: boolean }>(`/api/connections/timeline?${q}`);
}

export type CommonResponse = {
  nodes: ConnectionNode[];
  common: { node: ConnectionNode; links: ConnectionStep[] }[];
  between: { from: ConnectionNode; to: ConnectionNode; link: ConnectionStep }[];
};

export function fetchCommon(keys: string[]) {
  return getJson<CommonResponse>(`/api/connections/common?keys=${encodeURIComponent(keys.join(","))}`);
}

/** How a link is known, in plain words. */
export function basisText(step: Pick<ConnectionStep, "inferred" | "sources">): string {
  if (step.inferred && step.sources.length > 0 && step.sources.every((x) => /business appointment/i.test(x)))
    return "The official advice letter names this former minister. We linked the name to this MP or peer ourselves, because the letter gives no Parliament ID.";
  if (step.inferred) return "Matched by name only. Not confirmed by an official identifier such as a company number.";
  if (step.sources.length === 1 && step.sources[0] === "Companies House") return "Listed by Companies House.";
  return "Both names appear in the official record.";
}

/** Which way, as a short phrase relative to the name being viewed. */
export function directionWord(d: "out" | "in" | "none", name: string): string {
  return d === "in" ? `To ${name}` : d === "out" ? `From ${name}` : "No direction";
}

/** Build a CSV file and start a download. */
export function downloadCsv(filename: string, header: string[], rows: (string | number | null)[][]) {
  const cell = (v: string | number | null) => {
    const s = v == null ? "" : String(v);
    return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const text = [header, ...rows].map((r) => r.map(cell).join(",")).join("\n");
  const url = URL.createObjectURL(new Blob([text], { type: "text/csv;charset=utf-8" }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
