import * as React from "react";
import { Card } from "@/components/shared";
import { AnnotationCard } from "@/components/AnnotationCard";
import {
  getAnnotations,
  addAnnotation,
  updateAnnotation,
  deleteAnnotation,
  type Annotation,
} from "@/lib/annotations";
import { StickyNote } from "lucide-react";

type Props = {
  entityType: "person" | "organisation";
  entityId: number;
};

export function AnnotationsSection({ entityType, entityId }: Props) {
  const [annotations, setAnnotations] = React.useState<Annotation[]>(() =>
    getAnnotations(entityType, entityId)
  );
  const [newText, setNewText] = React.useState("");
  const [expanded, setExpanded] = React.useState(annotations.length > 0);

  React.useEffect(() => {
    setAnnotations(getAnnotations(entityType, entityId));
  }, [entityType, entityId]);

  const handleAdd = () => {
    const t = newText.trim();
    if (!t) return;
    const ann = addAnnotation(entityType, entityId, t);
    setAnnotations((prev) => [ann, ...prev]);
    setNewText("");
  };

  const handleEdit = (id: string, text: string) => {
    updateAnnotation(id, text);
    setAnnotations((prev) =>
      prev.map((a) => (a.id === id ? { ...a, text } : a))
    );
  };

  const handleDelete = (id: string) => {
    deleteAnnotation(id);
    setAnnotations((prev) => prev.filter((a) => a.id !== id));
  };

  return (
    <Card className="p-5 border-dashed border-2 border-amber-200/60 dark:border-amber-800/40 bg-amber-50/30 dark:bg-amber-950/20">
      <button
        type="button"
        onClick={() => setExpanded(!expanded)}
        className="w-full flex items-center gap-2 text-left"
      >
        <StickyNote className="w-5 h-5 text-amber-600 dark:text-amber-500" />
        <h3 className="text-lg font-semibold text-foreground">Your notes</h3>
        <span className="text-sm text-muted-foreground ml-auto">
          {annotations.length} note{annotations.length !== 1 ? "s" : ""}
        </span>
      </button>
      {expanded && (
        <div className="mt-4 space-y-3">
          <p className="text-sm text-muted-foreground">
            Private to you. Stored in your browser only. Not shared or verified.
          </p>
          <div className="flex gap-2">
            <textarea
              value={newText}
              onChange={(e) => setNewText(e.target.value)}
              placeholder="Jot a note — e.g. follow up on this, link to article…"
              className="flex-1 min-h-[60px] rounded-lg border border-border px-3 py-2 text-sm resize-y"
            />
            <button
              type="button"
              onClick={handleAdd}
              disabled={!newText.trim()}
              className="px-4 py-2 rounded-lg bg-primary text-primary-foreground hover:bg-primary/90 disabled:opacity-50 text-sm self-end"
            >
              Add
            </button>
          </div>
          <div className="space-y-2">
            {annotations.map((a) => (
              <AnnotationCard
                key={a.id}
                annotation={a}
                onEdit={handleEdit}
                onDelete={handleDelete}
              />
            ))}
            {annotations.length === 0 && (
              <p className="text-sm text-muted-foreground italic">
                No notes yet. Add one to keep track of your research.
              </p>
            )}
          </div>
        </div>
      )}
    </Card>
  );
}
