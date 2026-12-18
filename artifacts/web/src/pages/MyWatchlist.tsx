import * as React from "react";
import { Container, PageIntro, EntityCard, EmptyState } from "@/components/shared";
import { getWatchlist, removeFromWatchlist } from "@/lib/watchlist";
import { Star } from "lucide-react";

/** One feed link for the whole watchlist, so new records can arrive in a feed reader. */
function WatchlistFeed({ entries }: { entries: ReturnType<typeof getWatchlist> }) {
  const [copied, setCopied] = React.useState(false);
  const url = `${window.location.origin}/api/feeds/watchlist?items=${entries.map((e) => `${e.entityType}:${e.entityId}`).join(",")}`;
  return (
    <section className="mt-6 border border-[#b1b4b6] bg-white p-4 max-w-3xl" aria-labelledby="feed-h">
      <h2 id="feed-h" className="text-lg font-bold">Get told about new records</h2>
      <p className="mt-1 text-sm text-[#3f474b]">
        This link is a news feed of new records about everyone on your watchlist. Paste it into a feed reader app (for
        example the free Android app "Feeder", which needs no account). Nothing is sent from this site and there is no
        sign-up here. If you change your watchlist, copy the link again.
      </p>
      <p className="mt-2 break-all bg-[#f3f2f1] border border-[#b1b4b6] p-2 text-sm">{url}</p>
      <button
        type="button"
        className="btn-bevel !py-1 text-sm mt-2"
        onClick={async () => {
          try {
            await navigator.clipboard.writeText(url);
            setCopied(true);
            setTimeout(() => setCopied(false), 3000);
          } catch {
            setCopied(false);
          }
        }}
      >
        Copy feed link
      </button>
      <span className="ml-2 text-sm" role="status" aria-live="polite">
        {copied ? "Copied" : ""}
      </span>
    </section>
  );
}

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

      {entries.length > 0 && <WatchlistFeed entries={entries} />}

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
                aria-label={`Remove ${e.name ?? e.slug} from watchlist`}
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
