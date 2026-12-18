import React, { useState } from "react";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { Link } from "wouter";
import { Building2, Check, Loader2, X } from "lucide-react";
import { Card, Badge, EmptyState } from "@/components/shared";
import { adminFetch } from "@/lib/adminFetch";
import { getPersonRoute } from "@/lib/routes";

const baseUrl = import.meta.env.BASE_URL?.replace(/\/$/, "") || "";

type Item = {
  matchId: number;
  personName: string;
  personSlug: string;
  companyNumber: string;
  companyName: string | null;
  officerName: string;
  role: string;
  appointedOn: string | null;
  resignedOn: string | null;
  chUrl: string;
};

/** Review queue for Companies House officers matched to people by name only. */
export function ChMatchReviewPanel() {
  const qc = useQueryClient();
  const [message, setMessage] = useState<string | null>(null);
  const { data, isLoading, isError, error } = useQuery<{ items: Item[] }>({
    queryKey: ["admin-ch-matches"],
    queryFn: async () => {
      const res = await adminFetch(`${baseUrl}/api/admin/verification/ch-matches`);
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return res.json();
    },
  });
  const decide = useMutation({
    mutationFn: async (args: { id: number; decision: "confirm" | "reject" }) => {
      const res = await adminFetch(`${baseUrl}/api/admin/verification/ch-matches/${args.id}/${args.decision}`, { method: "POST" });
      if (!res.ok) throw new Error(await res.text().catch(() => res.statusText));
      return args.decision;
    },
    onSuccess: (d) => {
      setMessage(d === "confirm" ? "Confirmed — now shown as “Confirmed by reviewer”." : "Rejected — hidden from public pages.");
      qc.invalidateQueries({ queryKey: ["admin-ch-matches"] });
    },
    onError: (e) => setMessage(e instanceof Error ? e.message : "Failed"),
  });

  return (
    <Card className="p-4 mb-6">
      <h3 className="font-semibold flex items-center gap-2 mb-2">
        <Building2 className="w-4 h-4" /> Companies House name matches
        {data && <Badge variant="warning">{data.items.length} to review</Badge>}
      </h3>
      <p className="text-sm text-muted-foreground mb-4">
        These company officers have the same name as a person in our data. Companies House does not identify MPs, so
        each is shown publicly as “Inferred — name match only”. Confirm only if other evidence (for example the MP’s
        own register of interests) shows it is the same person.
      </p>
      {message && <p className="text-sm mb-3" role="status">{message}</p>}
      {isLoading && <Loader2 className="w-5 h-5 animate-spin" />}
      {isError && <p className="text-sm text-red-700">{error instanceof Error ? error.message : "Failed to load"}</p>}
      {data && data.items.length === 0 && <EmptyState title="Nothing to review" description="No unreviewed name matches." />}
      <ul className="space-y-2">
        {data?.items.map((m) => (
          <li key={m.matchId} className="rounded-lg bg-muted/40 p-3 flex flex-col md:flex-row md:items-center md:justify-between gap-2">
            <div className="text-sm min-w-0">
              <Link href={getPersonRoute(m.personSlug)} className="font-medium text-primary hover:underline">
                {m.personName}
              </Link>{" "}
              ↔ “{m.officerName}”, {m.role} of{" "}
              <a href={m.chUrl} target="_blank" rel="noopener noreferrer" className="text-primary hover:underline">
                {m.companyName ?? m.companyNumber}
              </a>
              <div className="text-xs text-muted-foreground">
                {m.appointedOn ?? "?"} – {m.resignedOn ?? "present"}
              </div>
            </div>
            <div className="flex gap-2 shrink-0">
              <button
                type="button"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ id: m.matchId, decision: "confirm" })}
                className="inline-flex items-center gap-1 text-sm px-3 py-1 rounded-md border border-border hover:bg-muted"
              >
                <Check className="w-4 h-4" /> Same person
              </button>
              <button
                type="button"
                disabled={decide.isPending}
                onClick={() => decide.mutate({ id: m.matchId, decision: "reject" })}
                className="inline-flex items-center gap-1 text-sm px-3 py-1 rounded-md border border-border hover:bg-muted"
              >
                <X className="w-4 h-4" /> Different person
              </button>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}
