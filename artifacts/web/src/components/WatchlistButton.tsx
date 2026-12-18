import * as React from "react";
import { Star } from "lucide-react";
import { isInWatchlist, toggleWatchlist } from "@/lib/watchlist";

type Props = {
  entityType: "person" | "organisation";
  entityId: number;
  slug: string;
  name?: string;
  onToggle?: (added: boolean) => void;
};

export function WatchlistButton({ entityType, entityId, slug, name, onToggle }: Props) {
  const [inList, setInList] = React.useState(() =>
    isInWatchlist(entityType, entityId)
  );

  const handleClick = () => {
    const added = toggleWatchlist({ entityType, entityId, slug, name });
    setInList(added);
    onToggle?.(added);
  };

  return (
    <span className="inline-flex items-center gap-2">
    <button
      type="button"
      onClick={handleClick}
      className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-sm transition-colors ${
        inList
          ? "border-amber-400 bg-amber-50 dark:bg-amber-950/40 text-amber-700 dark:text-amber-400"
          : "border-border hover:bg-muted/60 text-muted-foreground"
      }`}
      title={inList ? "Remove from watchlist" : "Add to watchlist for quick access"}
    >
      <Star
        className={`w-4 h-4 ${inList ? "fill-current" : ""}`}
        aria-hidden
      />
      {inList ? "Watching" : "Watch"}
    </button>
      <a href={`/api/feeds/${entityType}/${slug}`} className="link text-sm py-1" title="News feed of new records for a feed reader app">
        Updates feed<span className="sr-only"> for {name ?? slug}</span>
      </a>
    </span>
  );
}
