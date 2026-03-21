import * as React from "react";
import { Bookmark } from "lucide-react";
import { saveInvestigation, type SavedInvestigationType } from "@/lib/savedInvestigations";

type SaveInvestigationButtonProps = {
  type: SavedInvestigationType;
  payload: Record<string, unknown>;
  defaultName: string;
  className?: string;
};

export function SaveInvestigationButton({ type, payload, defaultName, className }: SaveInvestigationButtonProps) {
  const [saved, setSaved] = React.useState(false);
  const handleClick = () => {
    const name = window.prompt("Name this investigation:", defaultName);
    if (name && name.trim()) {
      saveInvestigation({ name: name.trim(), type, payload });
      setSaved(true);
    }
  };
  return (
    <button
      type="button"
      onClick={handleClick}
      className={className ?? "inline-flex items-center gap-1.5 px-2 py-1 rounded-lg text-sm text-muted-foreground hover:text-primary hover:bg-primary/5 border border-transparent hover:border-primary/20"}
      title="Save to My investigations for quick access later"
    >
      <Bookmark className="w-4 h-4" />
      {saved ? "Saved" : "Save"}
    </button>
  );
}
