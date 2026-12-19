import * as React from "react";
import { Link, useLocation, useSearch } from "wouter";
import { useQuery } from "@tanstack/react-query";
import { Loader2 } from "lucide-react";
import { Container, PageIntro, Window } from "@/components/shared";
import { NodePicker } from "@/components/connections/NodePicker";
import { fetchConnections, type ConnectionNode } from "@/lib/connections";
import { getPersonRoute } from "@/lib/routes";

type Hex = { n: string; q: number; r: number };
type MapPerson = { key: string; name: string; slug: string | null; party: string | null; match: boolean; detail: string[] };
type MapData = { link: ConnectionNode | null; kinds: string[]; seats: Record<string, MapPerson[]> };

const norm = (s: string) => s.toLowerCase().replace(/&/g, " and ").replace(/[^a-z0-9]+/g, " ").trim();
const R = 10; // hex radius in SVG units
const HW = Math.sqrt(3) * R;

function hexPoints(cx: number, cy: number) {
  const pts: string[] = [];
  for (let i = 0; i < 6; i++) {
    const a = (Math.PI / 180) * (60 * i - 30);
    pts.push(`${(cx + (R - 0.6) * Math.cos(a)).toFixed(1)},${(cy + (R - 0.6) * Math.sin(a)).toFixed(1)}`);
  }
  return pts.join(" ");
}

export default function ConstituencyMap() {
  const search = useSearch();
  const [, navigate] = useLocation();
  const params = React.useMemo(() => new URLSearchParams(search), [search]);
  const linkKey = params.get("link");
  const kind = params.get("kind") ?? "";
  const set = (next: Record<string, string | null>) => {
    const p = new URLSearchParams(search);
    for (const [k, v] of Object.entries(next)) (v ? p.set(k, v) : p.delete(k));
    navigate(`/map${p.toString() ? `?${p}` : ""}`, { replace: true });
  };

  const hexes = useQuery({
    queryKey: ["hexmap"],
    queryFn: async () => (await (await fetch("/data/constituencies-hex.json")).json()) as { layout: string; hexes: Record<string, Hex> },
    staleTime: Infinity,
  });
  const linkNode = useQuery({
    queryKey: ["connections-node", linkKey],
    queryFn: async () => (await fetchConnections(linkKey!, 0, 1)).node,
    enabled: !!linkKey,
    staleTime: 10 * 60_000,
  });
  const data = useQuery({
    queryKey: ["map", linkKey, kind],
    queryFn: async () => {
      const q = new URLSearchParams();
      if (linkKey) q.set("link", linkKey);
      else if (kind) q.set("kind", kind);
      const res = await fetch(`/api/connections/map?${q}`);
      if (!res.ok) throw new Error("Could not load the map");
      return (await res.json()) as MapData;
    },
    staleTime: 5 * 60_000,
    placeholderData: (prev) => prev,
  });
  const [selected, setSelected] = React.useState<string | null>(null);
  const [find, setFind] = React.useState("");

  // Seats in our data, by normalised name.
  const seatPeople = React.useMemo(() => {
    const m = new Map<string, MapPerson[]>();
    for (const [name, people] of Object.entries(data.data?.seats ?? {})) m.set(norm(name), people);
    return m;
  }, [data.data]);

  const layout = React.useMemo(() => {
    const list = Object.entries(hexes.data?.hexes ?? {}).map(([id, h]) => {
      const odd = (h.r & 1) === 1;
      return { id, ...h, x: h.q * HW + (odd ? HW / 2 : 0), y: -h.r * R * 1.5 };
    });
    if (!list.length) return null;
    const xs = list.map((h) => h.x);
    const ys = list.map((h) => h.y);
    const minX = Math.min(...xs) - HW;
    const minY = Math.min(...ys) - R * 2;
    return { list, minX, minY, w: Math.max(...xs) - minX + HW, h: Math.max(...ys) - minY + R * 2 };
  }, [hexes.data]);

  const filtering = !!linkKey || !!kind;
  const seatsMatched = layout ? layout.list.filter((h) => seatPeople.get(norm(h.n))?.some((p) => p.match)) : [];
  const selHex = layout?.list.find((h) => h.id === selected) ?? null;
  const selPeople = selHex ? (seatPeople.get(norm(selHex.n)) ?? []) : [];
  const findHits = find.trim().length >= 2 && layout ? layout.list.filter((h) => norm(h.n).includes(norm(find))).slice(0, 8) : [];

  return (
    <Container className="py-10">
      <PageIntro
        title="Map of Commons seats"
        description="Each hexagon is one House of Commons seat (2024 boundaries). Choose a name to see which seats have an MP linked to it, or choose a kind of record. Tap a seat to see its MPs."
      />
      <div className="mb-6 grid gap-4 md:grid-cols-2">
        <NodePicker
          id="map-link"
          label="Seats whose MP is linked to…"
          value={linkKey ? (linkNode.data ?? null) : null}
          onChange={(n) => set({ link: n?.key ?? null, kind: null })}
        />
        <div>
          <label htmlFor="map-kind" className="text-sm font-bold">
            …or seats whose MP has a record of this kind
          </label>
          <select id="map-kind" className="mt-1 block w-full border-2 border-[#0b0c0c] bg-white p-2 text-sm" value={linkKey ? "" : kind} onChange={(e) => set({ kind: e.target.value || null, link: null })}>
            <option value="">Any (no highlight)</option>
            {(data.data?.kinds ?? []).map((k) => (
              <option key={k} value={k}>
                {k}
              </option>
            ))}
          </select>
        </div>
      </div>

      {(hexes.isLoading || data.isLoading) && (
        <p className="flex items-center gap-2 text-sm text-[#505a5f]" role="status">
          <Loader2 className="h-4 w-4 animate-spin" aria-hidden="true" /> Loading the map…
        </p>
      )}
      {(hexes.isError || data.isError) && <p className="text-sm text-[#942514]" role="alert">Could not load the map.</p>}

      {layout && data.data && (
        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_22rem]">
          <div>
            <p className="mb-2 text-sm text-[#3f474b]" role="status">
              {filtering
                ? `${seatsMatched.length} of ${layout.list.length} seats are highlighted: an MP for the seat in our records ${linkKey ? `is linked to ${linkNode.data?.name ?? "this name"}` : `has a record of the kind "${kind}"`}.`
                : `${layout.list.length} seats. Choose a name or a kind of record above to highlight seats.`}
            </p>
            <div className="border border-[#b1b4b6] bg-white p-2">
              <svg viewBox={`${layout.minX} ${layout.minY} ${layout.w} ${layout.h}`} className="h-auto w-full" aria-hidden="true">
                {layout.list.map((h) => {
                  const on = filtering && seatPeople.get(norm(h.n))?.some((p) => p.match);
                  return (
                    <polygon
                      key={h.id}
                      points={hexPoints(h.x, h.y)}
                      fill={on ? "#1d70b8" : filtering ? "#e8e9ea" : "#c9cdd0"}
                      stroke={selected === h.id ? "#0b0c0c" : "white"}
                      strokeWidth={selected === h.id ? 2.5 : 0.6}
                      className="cursor-pointer"
                      onClick={() => setSelected(h.id)}
                    >
                      <title>{h.n}</title>
                    </polygon>
                  );
                })}
              </svg>
            </div>
            <p className="mt-2 text-xs text-[#505a5f]">
              Blue: highlighted seat. Grey: not highlighted. A highlight is yes or no only; it is not a score. Seat layout from Open Innovations hexmaps (MIT licence).
            </p>
          </div>

          <div className="space-y-4">
            <div>
              <label htmlFor="map-find" className="text-sm font-bold">
                Find a seat
              </label>
              <input id="map-find" type="search" className="mt-1 block w-full border-2 border-[#0b0c0c] bg-white p-2" value={find} onChange={(e) => setFind(e.target.value)} placeholder="For example: Leeds" />
              {findHits.length > 0 && (
                <ul className="mt-1 border border-[#b1b4b6] bg-white">
                  {findHits.map((h) => (
                    <li key={h.id}>
                      <button type="button" className="block w-full p-2 text-left text-sm hover:bg-[#f3f2f1]" onClick={() => (setSelected(h.id), setFind(""))}>
                        {h.n}
                      </button>
                    </li>
                  ))}
                </ul>
              )}
            </div>

            <Window title={selHex ? selHex.n : "Seat"} bodyClassName="p-3">
              <div aria-live="polite">
                {!selHex ? (
                  <p className="text-sm text-[#3f474b]">Tap a hexagon, or find a seat by name, to see the MPs we hold for it.</p>
                ) : selPeople.length === 0 ? (
                  <p className="text-sm text-[#505a5f]">No MP for this seat in our records.</p>
                ) : (
                  <ul className="space-y-3 text-sm">
                    {selPeople.map((p) => (
                      <li key={p.key}>
                        {p.slug ? (
                          <Link href={getPersonRoute(p.slug)} className="link font-bold">
                            {p.name}
                          </Link>
                        ) : (
                          <strong>{p.name}</strong>
                        )}
                        {p.party && <span className="text-[#505a5f]"> · {p.party}</span>}
                        {p.detail.length > 0 && (
                          <ul className="mt-1 list-disc pl-5">
                            {p.detail.map((d) => (
                              <li key={d}>{d}</li>
                            ))}
                          </ul>
                        )}
                        <p className="mt-1">
                          <Link href={`/connections?start=${encodeURIComponent(p.key)}`} className="link text-xs">
                            See {p.name}&apos;s connections
                          </Link>
                        </p>
                      </li>
                    ))}
                  </ul>
                )}
                {selPeople.length > 1 && <p className="mt-2 text-xs text-[#505a5f]">Every MP we hold for this seat is listed, including former MPs.</p>}
              </div>
            </Window>

            {filtering && (
              <details className="border border-[#b1b4b6] bg-white p-3 text-sm">
                <summary className="cursor-pointer font-bold">Highlighted seats as a list ({seatsMatched.length})</summary>
                <ul className="mt-2 space-y-1">
                  {[...seatsMatched]
                    .sort((a, b) => a.n.localeCompare(b.n))
                    .map((h) => (
                      <li key={h.id}>
                        <button type="button" className="link text-left underline" onClick={() => setSelected(h.id)}>
                          {h.n}
                        </button>
                      </li>
                    ))}
                </ul>
              </details>
            )}
          </div>
        </div>
      )}
    </Container>
  );
}
