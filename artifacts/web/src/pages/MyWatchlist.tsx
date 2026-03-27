import * as React from "react";
import { Container, PageIntro, EntityCard, EmptyState } from "@/components/shared";
import { getWatchlist, removeFromWatchlist } from "@/lib/watchlist";
import { Star } from "lucide-react";

export default function MyWatchlist() {
  const [entries, setEntries] = React.useState(getWatchlist);

  React.useEffect(() => {
    const handler = () => setEntries(getWatchlist());
    window.addEventListener("storage", handler);
    return () => window.removeEventListener("storage", handler);
  }, []);

  const handleRemove = (entityType: "person" | "organisation", entityId: number) => {
    if (!window.confirm("Remove this profile from your watchlist?")) return;
    removeFromWatchlist(entityType, entityId);
    setEntries(getWatchlist());
  };

  return (
    <Container className="py-12">
      <PageIntro
        title="My Watchlist"
        description="Quick access to people and organisations you're tracking. Stored locally — no account needed."
      />

      {entries.length === 0 && (
        <EmptyState
          icon={Star}
          title="Your watchlist is empty"
          description="Click Watch on a person or organisation profile to add them here."
        />
      )}

      {entries.length > 0 && (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6 mt-8">
          {entries.map((e) => (
            <div key={`${e.entityType}-${e.entityId}`} className="relative group">
              <EntityCard
                name={e.name ?? e.slug}
                subtitle={e.entityType === "person" ? "Person" : "Organisation"}
                entityType={e.entityType}
                slug={e.slug}
              />
              <button
                type="button"
                onClick={() => handleRemove(e.entityType, e.entityId)}
                className="absolute top-2 right-2 p-1.5 rounded-lg bg-background/90 border border-border hover:bg-muted/60 text-muted-foreground hover:text-red-600"
                title="Remove from watchlist"
              >
                <Star className="w-4 h-4 fill-current" />
              </button>
            </div>
          ))}
        </div>
      )}
    </Container>
  );
}
