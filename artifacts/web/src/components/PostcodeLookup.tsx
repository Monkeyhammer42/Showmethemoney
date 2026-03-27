import * as React from "react";
import { MapPin, Loader2, AlertCircle } from "lucide-react";

type PostcodeLookupProps = {
  onResolve?: (postcode: string) => void;
  placeholder?: string;
  className?: string;
};

/**
 * Postcode lookup component for Who Represents Me.
 * Full postcode→ward resolution requires ONS/OS data or an external API.
 * For now, shows input with a note that we use council selection.
 */
export function PostcodeLookup({
  onResolve,
  placeholder = "Enter postcode (e.g. SW1A 1AA)",
  className = "",
}: PostcodeLookupProps) {
  const [postcode, setPostcode] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [message, setMessage] = React.useState<string | null>(null);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = postcode.trim().toUpperCase().replace(/\s+/g, " ");
    if (!trimmed) return;
    setLoading(true);
    setMessage(null);

    // Stub: postcode lookup not yet implemented. Use council selector instead.
    setTimeout(() => {
      setLoading(false);
      setMessage(
        "Postcode lookup is not yet available. We need ONS postcode data or an external API. Use the council selector below to find your councillors."
      );
      onResolve?.(trimmed);
    }, 500);
  };

  return (
    <div className={className}>
      <p className="text-sm text-muted-foreground mb-3">
        There is no <code className="text-xs bg-muted px-1 rounded">/api</code> postcode route yet—resolution needs ONS boundary data or a geocoding partner. Submitting below confirms the stub and nudges you to the council list.
      </p>
      <form onSubmit={handleSubmit} className="flex flex-col sm:flex-row gap-3">
        <div className="relative flex-1">
          <MapPin className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-muted-foreground" />
          <input
            type="text"
            value={postcode}
            onChange={(e) => setPostcode(e.target.value)}
            placeholder={placeholder}
            className="w-full pl-10 pr-4 py-3 rounded-xl border border-border bg-background text-foreground placeholder:text-muted-foreground focus:outline-none focus:ring-2 focus:ring-primary/20 focus:border-primary"
            disabled={loading}
          />
        </div>
        <button
          type="submit"
          disabled={loading}
          className="px-6 py-3 rounded-xl bg-primary text-primary-foreground font-medium hover:bg-primary/90 disabled:opacity-50 inline-flex items-center justify-center gap-2"
        >
          {loading ? (
            <>
              <Loader2 className="w-4 h-4 animate-spin" />
              Looking up…
            </>
          ) : (
            "Find my councillors"
          )}
        </button>
      </form>
      {message && (
        <div className="mt-4 p-4 rounded-xl border border-amber-200 bg-amber-50 dark:bg-amber-950/30 dark:border-amber-800 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-amber-600 dark:text-amber-400 shrink-0 mt-0.5" />
          <p className="text-sm text-amber-900 dark:text-amber-100">{message}</p>
        </div>
      )}
    </div>
  );
}
