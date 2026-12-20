/**
 * Party choices for a filter. Parties the Electoral Commission lists as de-registered go in their
 * own group, so two registrations with similar names (for example one current, one de-registered)
 * are easy to tell apart. Names are the Commission's own.
 */
export function PartyOptions({ parties }: { parties: { slug: string; name: string }[] }) {
  const gone = (n: string) => /\[de-registered/i.test(n);
  const current = parties.filter((p) => !gone(p.name));
  const old = parties.filter((p) => gone(p.name));
  return (
    <>
      <optgroup label="Registered parties">
        {current.map((p) => (
          <option key={p.slug} value={p.slug}>
            {p.name}
          </option>
        ))}
      </optgroup>
      {old.length > 0 && (
        <optgroup label="De-registered parties">
          {old.map((p) => (
            <option key={p.slug} value={p.slug}>
              {p.name}
            </option>
          ))}
        </optgroup>
      )}
    </>
  );
}
