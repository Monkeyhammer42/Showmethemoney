import * as React from "react";
import { Card } from "@/components/shared";
import { formatDate } from "@/lib/format";
import { Pencil, Trash2 } from "lucide-react";
import type { Annotation } from "@/lib/annotations";

type Props = {
  annotation: Annotation;
  onEdit: (id: string, text: string) => void;
  onDelete: (id: string) => void;
};

export function AnnotationCard({ annotation, onEdit, onDelete }: Props) {
  const [editing, setEditing] = React.useState(false);
  const [draft, setDraft] = React.useState(annotation.text);

  const handleSave = () => {
    if (draft.trim() && draft !== annotation.text) {
      onEdit(annotation.id, draft.trim());
    }
    setEditing(false);
  };

  return (
    <Card className="p-3 border-border/80">
      {editing ? (
        <div className="space-y-2">
          <textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            className="w-full min-h-[60px] rounded-lg border border-border px-3 py-2 text-sm resize-y"
            placeholder="Edit your note…"
            autoFocus
          />
          <div className="flex gap-2">
            <button
              type="button"
              onClick={handleSave}
              className="px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                setDraft(annotation.text);
                setEditing(false);
              }}
              className="px-3 py-1.5 rounded-lg border border-border text-sm"
            >
              Cancel
            </button>
          </div>
        </div>
      ) : (
        <div className="flex justify-between gap-2">
          <div className="flex-1 min-w-0">
            <p className="text-sm text-foreground whitespace-pre-wrap">{annotation.text}</p>
            <p className="mt-1 text-xs text-muted-foreground">
              {formatDate(annotation.createdAt)}
            </p>
          </div>
          <div className="flex items-start gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setEditing(true)}
              className="p-1.5 rounded hover:bg-muted/60 text-muted-foreground hover:text-foreground"
              title="Edit"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => onDelete(annotation.id)}
              className="p-1.5 rounded hover:bg-muted/60 text-muted-foreground hover:text-red-600"
              title="Delete"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}
    </Card>
  );
}
