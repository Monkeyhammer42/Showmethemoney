import * as React from "react";
import { Link } from "wouter";
import { ExternalLink } from "lucide-react";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import ExplainDataPanel from "@/components/ExplainDataPanel";
import { getRelationVisual, describeEdgeDirection } from "@/lib/influenceTokens";
import { formatMoney } from "@/lib/format";
import { getRecordRoute } from "@/lib/routes";

export type SelectedGraphEdge = {
  relationType: string;
  label: string | null;
  directness: string;
  confidenceBand: string;
  reviewStatus: string;
  recordId: number;
  recordTitle: string;
  recordDate: string | null;
  sourceId: number;
  sourceName: string;
  sourceNodeName?: string;
  targetNodeName?: string;
  amount?: string | null;
};

type Props = {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  selectedEdge: SelectedGraphEdge | null;
};

export function GraphEvidenceSheet({ open, onOpenChange, selectedEdge }: Props) {
  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent className="w-full sm:max-w-md overflow-y-auto">
        <SheetHeader>
          <SheetTitle>Evidence for this link</SheetTitle>
          <SheetDescription>Open the record to verify the source.</SheetDescription>
        </SheetHeader>
        {selectedEdge && (
          <div className="mt-6 space-y-4">
            <div className="rounded-xl border border-blue-200 bg-blue-50/60 p-4 text-sm dark:border-blue-900/50 dark:bg-blue-950/30">
              <div className="font-semibold text-foreground mb-1">Why am I seeing this?</div>
              <p className="text-muted-foreground">
                {selectedEdge.sourceNodeName && selectedEdge.targetNodeName ? (
                  <>
                    This connection exists because <strong>{selectedEdge.sourceNodeName}</strong> is linked to{" "}
                    <strong>{selectedEdge.targetNodeName}</strong> via the record below. Source: {selectedEdge.sourceName}.
                  </>
                ) : (
                  <>This connection is recorded in the canonical record below. Source: {selectedEdge.sourceName}.</>
                )}
              </p>
            </div>
            {(() => {
              const v = getRelationVisual(selectedEdge.relationType);
              const dir =
                selectedEdge.sourceNodeName && selectedEdge.targetNodeName
                  ? describeEdgeDirection(
                      selectedEdge.relationType,
                      selectedEdge.sourceNodeName,
                      selectedEdge.targetNodeName,
                    )
                  : null;
              return (
                <div className={`rounded-xl border p-4 ${v.chipClass}`}>
                  <div className="text-xs font-semibold uppercase opacity-80">{v.friendlyLabel}</div>
                  {dir && <div className="mt-2 text-sm text-foreground/90">{dir}</div>}
                  {selectedEdge.amount && (
                    <div className="mt-2 text-lg font-semibold tabular-nums">{formatMoney(selectedEdge.amount)}</div>
                  )}
                  {selectedEdge.label && <div className="mt-1 text-sm font-medium">{selectedEdge.label}</div>}
                </div>
              );
            })()}
            <div>
              <div className="text-sm font-semibold">{selectedEdge.recordTitle}</div>
              {selectedEdge.recordDate && (
                <div className="text-xs text-muted-foreground mt-1">
                  {new Date(selectedEdge.recordDate).toLocaleDateString()}
                </div>
              )}
            </div>
            <Link
              href={getRecordRoute(selectedEdge.recordId)}
              className="inline-flex items-center gap-2 text-sm font-medium text-primary hover:underline"
            >
              Open record <ExternalLink className="w-3.5 h-3.5" />
            </Link>
            <ExplainDataPanel
              sources={[{ id: selectedEdge.sourceId, name: selectedEdge.sourceName }]}
              note={`Relationship from record #${selectedEdge.recordId}.`}
            />
          </div>
        )}
      </SheetContent>
    </Sheet>
  );
}
