import * as React from "react";
import { Link } from "wouter";
import { Loader2, AlertCircle, ExternalLink } from "lucide-react";
import { getPersonRoute } from "@/lib/routes";

type LookupResult = {
  constituency: string;
  constituencyUrl: string | null;
  memberName: string | null;
  party: string | null;
  parliamentMemberId: number | null;
  parliamentUrl: string | null;
  profileSlug: string | null;
};

const POSTCODE_RE = /^[A-Z]{1,2}[0-9][A-Z0-9]?\s?[0-9][A-Z]{2}$/;

/**
 * Find your MP from a postcode. Uses UK Parliament's public constituency search (via our API).
 * The postcode is not stored.
 */
export function PostcodeLookup({
  className = "",
  headingLevel = 2,
  onFound,
}: {
  className?: string;
  headingLevel?: 2 | 3;
  /** Called with the MP's profile slugs once a postcode has been looked up. */
  onFound?: (slugs: string[]) => void;
}) {
  const id = React.useId();
  const [postcode, setPostcode] = React.useState("");
  const [loading, setLoading] = React.useState(false);
  const [error, setError] = React.useState<string | null>(null);
  const [results, setResults] = React.useState<LookupResult[] | null>(null);
  const H = headingLevel === 2 ? "h2" : "h3";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const value = postcode.trim().toUpperCase().replace(/\s+/g, " ");
    setResults(null);
    // Clear the previous MP's details straight away, so they never sit under a new error.
    onFound?.([]);
    if (!POSTCODE_RE.test(value)) {
      setError("Enter a full UK postcode, like SW1A 2AA");
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const res = await fetch(`/api/postcode-lookup?postcode=${encodeURIComponent(value)}`);
      const body = (await res.json().catch(() => ({}))) as { results?: LookupResult[]; error?: string };
      if (!res.ok) throw new Error(body.error || "The lookup did not work. Try again later.");
      setResults(body.results ?? []);
      onFound?.((body.results ?? []).map((r) => r.profileSlug).filter((x): x is string => !!x));
    } catch (err) {
      setError(err instanceof Error ? err.message : "The lookup did not work. Try again later.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className={className}>
      <form onSubmit={handleSubmit} noValidate>
        <label htmlFor={`${id}-pc`} className="block font-bold mb-1">
          Postcode
        </label>
        <p id={`${id}-hint`} className="text-sm text-muted-foreground mb-2">
          For example, SW1A 2AA. We pass it to UK Parliament&apos;s public lookup and do not store it.
        </p>
        {error && (
          <p id={`${id}-err`} className="text-sm font-bold text-[#d4351c] mb-2 flex items-center gap-1.5" role="alert">
            <AlertCircle className="w-4 h-4" aria-hidden="true" />
            {error}
          </p>
        )}
        <div className="flex flex-col sm:flex-row gap-2">
          <input
            id={`${id}-pc`}
            type="text"
            autoComplete="postal-code"
            inputMode="text"
            spellCheck={false}
            value={postcode}
            onChange={(e) => setPostcode(e.target.value)}
            aria-describedby={`${id}-hint${error ? ` ${id}-err` : ""}`}
            aria-invalid={error ? true : undefined}
            className={`w-full sm:w-56 px-3 py-2 border-2 bg-white text-foreground ${error ? "border-[#d4351c]" : "border-[#0b0c0c]"}`}
            disabled={loading}
          />
          <button type="submit" disabled={loading} className="btn-primary inline-flex items-center justify-center gap-2">
            {loading ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" aria-hidden="true" />
                Looking up…
              </>
            ) : (
              "Find my MP"
            )}
          </button>
        </div>
      </form>

      <div aria-live="polite">
        {results && results.length === 0 && (
          <p className="mt-4 text-sm">No constituency was found for that postcode. Check it and try again.</p>
        )}
        {results && results.length > 0 && (
          <div className="mt-4 space-y-3">
            {results.map((r) => (
              <div key={r.constituency} className="border-l-4 border-[#0a4fc4] bg-white p-3">
                <H className="font-bold text-base">{r.constituency}</H>
                {r.memberName ? (
                  <p className="mt-1">
                    Current MP:{" "}
                    {r.profileSlug ? (
                      <Link href={getPersonRoute(r.profileSlug)} className="link font-bold">
                        {r.memberName}
                      </Link>
                    ) : (
                      <span className="font-bold">{r.memberName}</span>
                    )}
                    {r.party ? ` (${r.party})` : ""}
                  </p>
                ) : (
                  <p className="mt-1">This seat has no current MP listed (for example, during an election).</p>
                )}
                <p className="mt-1 text-sm flex flex-wrap gap-x-4 gap-y-1">
                  {r.profileSlug && (
                    <Link href={getPersonRoute(r.profileSlug)} className="link">
                      See their records on this site
                    </Link>
                  )}
                  {r.parliamentUrl && (
                    <a href={r.parliamentUrl} className="link inline-flex items-center gap-1" target="_blank" rel="noreferrer">
                      Contact details on parliament.uk
                      <ExternalLink className="w-3.5 h-3.5" aria-hidden="true" />
                      <span className="sr-only">(opens in new tab)</span>
                    </a>
                  )}
                </p>
              </div>
            ))}
            <p className="text-xs text-muted-foreground">Source: UK Parliament Members API.</p>
          </div>
        )}
      </div>
    </div>
  );
}
