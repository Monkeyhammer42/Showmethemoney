import * as React from "react";
import { useLocation, Link } from "wouter";
import { Container, PageIntro, Card, EmptyState } from "@/components/shared";
import {
  getSavedInvestigations,
  deleteInvestigation,
  createInvestigationFolder,
  getInvestigationFolders,
  deleteInvestigationFolder,
  updateInvestigation,
  type SavedInvestigation,
} from "@/lib/savedInvestigations";
import { setExploreQueueFromInvestigations } from "@/lib/graphExploreQueue";
import { Bookmark, Trash2, ExternalLink } from "lucide-react";

function getLoadHref(inv: SavedInvestigation): string {
  switch (inv.type) {
    case "entity":
      const et = inv.payload.entityType as string;
      const slug = inv.payload.slug as string;
      if (et === "person") return `/person/${slug}`;
      if (et === "organisation") return `/organisation/${slug}`;
      if (et === "appg") return `/appg/${slug}`;
      return "/search";
    case "compare":
      const left = inv.payload.left as string;
      const right = inv.payload.right as string;
      return `/compare?left=${encodeURIComponent(left)}&right=${encodeURIComponent(right)}`;
    case "path":
      const from = inv.payload.from as string;
      const to = inv.payload.to as string;
      return `/graph-explorer?mode=path&from=${encodeURIComponent(from)}&to=${encodeURIComponent(to)}`;
    case "query":
      const params = new URLSearchParams(inv.payload as Record<string, string>);
      return `/journalist?${params.toString()}`;
    case "record": {
      const recordId = inv.payload.recordId as number;
      return `/records/${recordId}`;
    }
    default:
      return "/search";
  }
}

export default function MyInvestigations() {
  const [, setLocation] = useLocation();
  const [investigations, setInvestigations] = React.useState<SavedInvestigation[]>(() => getSavedInvestigations());
  const [folders, setFolders] = React.useState(() => getInvestigationFolders());
  const [folderFilter, setFolderFilter] = React.useState<string | "all" | "ungrouped">("all");

  const refresh = () => {
    setInvestigations(getSavedInvestigations());
    setFolders(getInvestigationFolders());
  };

  const handleDelete = (id: string) => {
    deleteInvestigation(id);
    refresh();
  };

  const handleNewFolder = () => {
    const name = window.prompt("Folder name:");
    if (name && name.trim()) {
      createInvestigationFolder(name.trim());
      refresh();
    }
  };

  const handleDeleteFolder = (id: string) => {
    if (!window.confirm("Delete this folder? Investigations inside stay saved but lose the folder label.")) return;
    deleteInvestigationFolder(id);
    if (folderFilter === id) setFolderFilter("all");
    refresh();
  };

  const filtered = investigations.filter((inv) => {
    if (folderFilter === "all") return true;
    if (folderFilter === "ungrouped") return !inv.folderId;
    return inv.folderId === folderFilter;
  });

  const entityInvestigationsInView = filtered.filter((i) => i.type === "entity");

  const handleOpenFolderGraphQueue = () => {
    const href = setExploreQueueFromInvestigations(entityInvestigationsInView);
    if (href) setLocation(href);
    else window.alert("No saved entity profiles in this list to queue. Save people or organisations from their profiles first.");
  };

  return (
    <Container className="py-12">
      <PageIntro
        title="My investigations"
        description="Your saved entities, compare views, records, and filter sets. Use folders to group work; open a graph queue to step through saved entity profiles in Graph Explorer."
      />

      <div className="mb-6 flex flex-wrap items-center gap-2">
        <label className="text-sm text-muted-foreground">Folder</label>
        <select
          className="rounded-md border border-border bg-background px-3 py-1.5 text-sm"
          value={folderFilter}
          onChange={(e) => setFolderFilter(e.target.value as typeof folderFilter)}
        >
          <option value="all">All</option>
          <option value="ungrouped">Ungrouped</option>
          {folders.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </select>
        <button type="button" onClick={handleNewFolder} className="text-sm font-medium text-primary hover:underline">
          New folder
        </button>
        {folderFilter !== "all" && folderFilter !== "ungrouped" && (
          <button
            type="button"
            onClick={() => handleDeleteFolder(folderFilter)}
            className="text-sm text-muted-foreground hover:text-destructive"
          >
            Delete folder
          </button>
        )}
        <button
          type="button"
          onClick={handleOpenFolderGraphQueue}
          className="ml-auto text-sm font-medium rounded-md border border-border px-3 py-1.5 hover:bg-muted/60"
        >
          Open graph queue (entities in view)
        </button>
      </div>

      {investigations.length === 0 ? (
        <EmptyState
          icon={Bookmark}
          title="Nothing saved yet"
          description="Save from a profile, compare page, records list, or research workspace. Use the Save button when you find something worth returning to."
        />
      ) : filtered.length === 0 ? (
        <EmptyState icon={Bookmark} title="Nothing in this folder" description="Change folder filter or add items." />
      ) : (
        <div className="space-y-3">
          {filtered.map((inv) => (
            <Card key={inv.id} className="p-4 flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="font-semibold text-foreground">{inv.name}</div>
                <div className="text-sm text-muted-foreground capitalize">{inv.type}</div>
                {inv.notes && <div className="text-xs text-muted-foreground mt-1">{inv.notes}</div>}
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <select
                  className="text-xs rounded-md border border-border bg-background px-2 py-1"
                  value={inv.folderId ?? ""}
                  onChange={(e) => {
                    const v = e.target.value;
                    updateInvestigation(inv.id, { folderId: v ? v : null });
                    refresh();
                  }}
                  aria-label="Move to folder"
                >
                  <option value="">No folder</option>
                  {folders.map((f) => (
                    <option key={f.id} value={f.id}>
                      {f.name}
                    </option>
                  ))}
                </select>
                <Link href={getLoadHref(inv)}>
                  <button
                    type="button"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-primary text-primary-foreground text-sm font-medium hover:bg-primary/90"
                  >
                    <ExternalLink className="w-4 h-4" />
                    Load
                  </button>
                </Link>
                <button
                  type="button"
                  onClick={() => handleDelete(inv.id)}
                  className="p-1.5 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10"
                  aria-label="Delete"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
              </div>
            </Card>
          ))}
        </div>
      )}
    </Container>
  );
}
