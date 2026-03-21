import * as React from "react";
import { useLocation, Link } from "wouter";
import { Container, PageIntro, Card, EmptyState } from "@/components/shared";
import { getSavedInvestigations, deleteInvestigation, type SavedInvestigation } from "@/lib/savedInvestigations";
import { Bookmark, Trash2, ExternalLink } from "lucide-react";

function getLoadHref(inv: SavedInvestigation): string {
  switch (inv.type) {
    case "entity":
      const et = inv.payload.entityType as string;
      const slug = inv.payload.slug as string;
      if (et === "person") return `/person/${slug}`;
      if (et === "organisation") return `/organisation/${slug}`;
      if (et === "appg") return `/appg/${slug}`;
      return "/search";
    case "compare":
      const left = inv.payload.left as string;
      const right = inv.payload.right as string;
      return `/compare?left=${encodeURIComponent(left)}&right=${encodeURIComponent(right)}`;
    case "path":
      const from = inv.payload.from as string;
      const to = inv.payload.to as string;
      return `/graph-explorer?mode=path&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    case "query":
      const params = new URLSearchParams(inv.payload as Record<string, string>);
      return `/journalist?${params.toString()}`;
    default:
      return "/search";
  }
}

export default function MyInvestigations() {
  const [, setLocation] = useLocation();
  const [investigations, setInvestigations] = React.useState<SavedInvestigation[]>(() => getSavedInvestigations());

  const handleDelete = (id: string) => {
    deleteInvestigation(id);
    setInvestigations(getSavedInvestigations());
  };

  const handleLoad = (inv: SavedInvestigation) => {
    setLocation(getLoadHref(inv));
  };

  return (
    <Container className="py-12">
      <PageIntro
        title="My investigations"
        description="Your saved entities, compare views, and filter sets. Stored locally — no account needed."
      />

      {investigations.length === 0 ? (
        <EmptyState
          icon={Bookmark}
          title="Nothing saved yet"
          description="Save from a profile, compare page, or research workspace. Use the Save button when you find something worth returning to."
        />
      ) : (
        <div className="space-y-3">
          {investigations.map((inv) => (
            <Card key={inv.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-foreground">{inv.name}</div>
                <div className="text-sm text-muted-foreground capitalize">{inv.type}</div>
                {inv.notes && <div className="text-xs text-muted-foreground mt-1">{inv.notes}</div>}
              </div>
              <div className="flex items-center gap-2">
                <Link href={getLoadHref(inv)}>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Load
                  </button>
                </Link>
                <button
                  type="button"
                  onClick={() => handleDelete(inv.id)}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  aria-label="Delete"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </Container>
  );
}
