import * as React from "react";

/**
 * Filter panel that is open beside the results on wide screens and folded away on phones,
 * so the first record is on screen without scrolling past every filter.
 */
export function FilterDetails({ className, innerClassName, active, children }: { className?: string; innerClassName?: string; active: number; children: React.ReactNode }) {
  const query = "(min-width: 1024px)";
  const [wide, setWide] = React.useState(() => typeof window !== "undefined" && window.matchMedia(query).matches);
  const [open, setOpen] = React.useState(wide);
  React.useEffect(() => {
    const mq = window.matchMedia(query);
    const on = () => {
      setWide(mq.matches);
      if (mq.matches) setOpen(true);
    };
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  return (
    <details
      className={className}
      open={wide || open}
      onToggle={(e) => {
        if (!wide) setOpen((e.currentTarget as HTMLDetailsElement).open);
      }}
    >
      <summary className="mb-3 cursor-pointer border-2 border-[#0b0c0c] bg-white px-3 py-2 font-bold lg:hidden">
        {open ? "Hide filters" : "Show filters"}
        {active > 0 && ` (${active} set)`}
      </summary>
      <div className={innerClassName}>{children}</div>
    </details>
  );
}
