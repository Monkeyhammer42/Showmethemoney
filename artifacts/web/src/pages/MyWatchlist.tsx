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
    removeFromWatchlist(entityType, entityId);
    setEntries(getWatchlist());
  };

  return (
    <Container className="py-12">
      <PageIntro
        title="My Watchlist"
        description="Entities you've added to your watchlist. Stored in your browser."
      />

      {entries.length === 0 && (
        <EmptyState
          icon={Star}
          title="No entities on your watchlist"
          description="Add people or organisations to your watchlist from their profiles to quickly access them here."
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
