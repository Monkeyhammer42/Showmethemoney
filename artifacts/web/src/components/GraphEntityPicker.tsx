import * as React from "react";
import { Building2, Search, User, Users, X } from "lucide-react";

export type PickedEntity = {
  entityType: "person" | "organisation" | "appg";
  id: number;
  label: string;
  slug: string;
  subtitle?: string | null;
};

type SearchHit = {
  id: number;
  label: string;
  slug: string;
  entityType: string;
  subtitle?: string | null;
};

function iconFor(type: string) {
  if (type === "person") return User;
  if (type === "organisation") return Building2;
  return Users;
}

type GraphEntityPickerProps = {
  label: string;
  value: PickedEntity | null;
  onChange: (v: PickedEntity | null) => void;
  placeholder?: string;
};

export function GraphEntityPicker({ label, value, onChange, placeholder }: GraphEntityPickerProps) {
  const [open, setOpen] = React.useState(false);
  const [expanded, setExpanded] = React.useState(false);
  const [q, setQ] = React.useState("");
  const [hits, setHits] = React.useState<SearchHit[]>([]);
  const [loading, setLoading] = React.useState(false);
  const rootRef = React.useRef<HTMLDivElement>(null);

  React.useEffect(() => {
    function onDoc(e: MouseEvent) {
      if (!rootRef.current?.contains(e.target as Node)) setOpen(false);
    }
    document.addEventListener("mousedown", onDoc);
    return () => document.removeEventListener("mousedown", onDoc);
  }, []);

  React.useEffect(() => {
    if (!open) setExpanded(false);
  }, [open]);

  React.useEffect(() => {
    if (!open || q.trim().length < 2) {
      setHits([]);
      return;
    }
    const t = setTimeout(async () => {
      setLoading(true);
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(q.trim())}`);
        if (!res.ok) throw new Error();
        const data = (await res.json()) as { results?: SearchHit[] };
        setHits(data.results ?? []);
      } catch {
        setHits([]);
      } finally {
        setLoading(false);
      }
    }, 280);
    return () => clearTimeout(t);
  }, [q, open]);

  function pick(hit: SearchHit) {
    if (hit.entityType !== "person" && hit.entityType !== "organisation" && hit.entityType !== "appg") return;
    onChange({
      entityType: hit.entityType,
      id: hit.id,
      label: hit.label,
      slug: hit.slug,
      subtitle: hit.subtitle,
    });
    setOpen(false);
    setQ("");
    setHits([]);
  }

  const IconSel = value ? iconFor(value.entityType) : User;

  return (
    <div ref={rootRef} className="relative">
      <label className="text-xs font-medium text-muted-foreground">{label}</label>

      {value && !open ? (
        <div className="mt-1 flex items-center gap-2 rounded-xl border border-border/60 bg-muted/30 px-3 py-2.5 shadow-sm">
          <IconSel className="w-4 h-4 shrink-0 text-muted-foreground" />
          <div className="min-w-0 flex-1">
            <div className="text-sm font-semibold truncate">{value.label}</div>
            <div className="text-[11px] text-muted-foreground capitalize">
              {value.entityType} · id {value.id}
            </div>
          </div>
          <button
            type="button"
            className="text-xs px-2 py-1 rounded-lg border border-border/60 hover:bg-background"
            onClick={() => {
              onChange(null);
              setOpen(true);
              setQ("");
            }}
          >
            Change
          </button>
          <button
            type="button"
            className="p-1 rounded-lg text-muted-foreground hover:text-foreground hover:bg-background"
            aria-label="Clear"
            onClick={() => onChange(null)}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : (
        <>
          <div className="mt-1 flex rounded-xl border border-border/60 bg-background shadow-sm overflow-hidden focus-within:ring-2 focus-within:ring-primary/20">
            <div className="pl-3 flex items-center text-muted-foreground">
              <Search className="w-4 h-4" />
            </div>
            <input
              className="flex-1 min-w-0 px-2 py-2.5 text-sm bg-transparent outline-none"
              placeholder={placeholder ?? "Type at least 2 characters…"}
              value={q}
              onChange={(e) => {
                setQ(e.target.value);
                setOpen(true);
              }}
              onFocus={() => setOpen(true)}
              autoFocus={!value}
            />
          </div>
          {open && (
            <div
              className={`absolute z-[60] mt-1 w-full overflow-auto rounded-xl border border-border bg-popover shadow-lg ${
                expanded ? "max-h-[min(70vh,480px)]" : "max-h-64"
              }`}
            >
              {q.trim().length < 2 ? (
                <div className="px-3 py-3 text-xs text-muted-foreground">Keep typing to search…</div>
              ) : loading ? (
                <div className="px-3 py-3 text-xs text-muted-foreground">Searching…</div>
              ) : hits.length === 0 ? (
                <div className="px-3 py-3 text-xs text-muted-foreground">No matches.</div>
              ) : (
                <>
                  {(expanded ? hits : hits.slice(0, 12)).map((hit) => {
                    const Icon = iconFor(hit.entityType);
                    return (
                      <button
                        key={`${hit.entityType}-${hit.id}`}
                        type="button"
                        className="w-full flex items-start gap-2 px-3 py-2.5 text-left text-sm hover:bg-muted/80 border-b border-border/40 last:border-0"
                        onMouseDown={(e) => e.preventDefault()}
                        onClick={() => pick(hit)}
                      >
                        <Icon className="w-4 h-4 mt-0.5 shrink-0 text-muted-foreground" />
                        <div className="min-w-0">
                          <div className="font-medium truncate">{hit.label}</div>
                          {hit.subtitle && (
                            <div className="text-xs text-muted-foreground truncate">{hit.subtitle}</div>
                          )}
                          <div className="text-[10px] uppercase tracking-wide text-muted-foreground mt-0.5">
                            {hit.entityType}
                          </div>
                        </div>
                      </button>
                    );
                  })}
                  {hits.length > 12 && !expanded && (
                    <button
                      type="button"
                      className="w-full px-3 py-2 text-xs font-medium text-primary hover:bg-muted/60 border-t border-border/40"
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => setExpanded(true)}
                    >
                      Show all {hits.length} results
                    </button>
                  )}
                </>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
