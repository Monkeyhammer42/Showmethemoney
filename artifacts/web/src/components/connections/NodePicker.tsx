import * as React from "react";
import { useQuery } from "@tanstack/react-query";
import { searchConnectionNodes, TYPE_LABEL, type ConnectionNode } from "@/lib/connections";

/** Pick a person, organisation or APPG by name. Results are plain buttons, so it works with any input method. */
export function NodePicker({
  label,
  value,
  onChange,
  id,
}: {
  label: string;
  value: ConnectionNode | null;
  onChange: (n: ConnectionNode | null) => void;
  id: string;
}) {
  const [text, setText] = React.useState("");
  const [q, setQ] = React.useState("");
  React.useEffect(() => {
    const t = setTimeout(() => setQ(text.trim()), 250);
    return () => clearTimeout(t);
  }, [text]);

  const results = useQuery({
    queryKey: ["connections-search", q],
    queryFn: () => searchConnectionNodes(q),
    enabled: q.length >= 2 && !value,
    staleTime: 60_000,
  });

  if (value) {
    return (
      <div>
        <p className="text-sm font-bold">{label}</p>
        <div className="mt-1 flex flex-wrap items-center gap-2 border border-[#b1b4b6] bg-white p-2">
          <span className="min-w-0 flex-1 break-words">
            <strong>{value.name}</strong>
            <span className="block text-xs text-[#505a5f]">
              {TYPE_LABEL[value.type]}
              {value.subtitle ? ` · ${value.subtitle}` : ""}
            </span>
          </span>
          <button
            type="button"
            className="btn-bevel !py-1 text-sm"
            onClick={() => {
              onChange(null);
              setText("");
            }}
          >
            Change<span className="sr-only"> {label.toLowerCase()}</span>
          </button>
        </div>
      </div>
    );
  }

  const list = results.data?.results ?? [];
  return (
    <div>
      <label htmlFor={id} className="text-sm font-bold">
        {label}
      </label>
      <input
        id={id}
        type="search"
        value={text}
        onChange={(e) => setText(e.target.value)}
        placeholder="Type at least 2 letters of a name"
        autoComplete="off"
        className="mt-1 block w-full border-2 border-[#0b0c0c] bg-white px-2 py-2 text-base focus:outline focus:outline-[3px] focus:outline-[#ffdd00]"
        aria-describedby={`${id}-status`}
      />
      <p id={`${id}-status`} className="sr-only" aria-live="polite">
        {q.length >= 2 && results.data ? `${list.length} matches` : ""}
      </p>
      {q.length >= 2 && results.isLoading && <p className="mt-1 text-sm text-[#505a5f]">Searching…</p>}
      {q.length >= 2 && results.data && list.length === 0 && <p className="mt-1 text-sm text-[#505a5f]">No matching names.</p>}
      {list.length > 0 && (
        <ul className="mt-1 max-h-72 overflow-y-auto border border-[#b1b4b6] bg-white" aria-label={`Matches for ${label.toLowerCase()}`}>
          {list.map((n) => (
            <li key={n.key} className="border-b border-[#e5e5e5] last:border-0">
              <button type="button" className="block w-full px-2 py-2 text-left hover:bg-[#f3f2f1] focus:bg-[#ffdd00]" onClick={() => onChange(n)}>
                <span className="block font-bold break-words">{n.name}</span>
                <span className="block text-xs text-[#505a5f] break-words">
                  {TYPE_LABEL[n.type]}
                  {n.subtitle ? ` · ${n.subtitle}` : ""}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
