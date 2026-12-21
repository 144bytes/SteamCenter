/** A spinner and the words for it ("Loading"): never a spinner alone. `quiet` - beside a section's title. */
export function Busy({ label, quiet }: { label: string; quiet?: boolean }) {
  return (
    <span className={`busy${quiet ? " quiet" : ""}`} role="status">
      <span className="spinner" aria-hidden="true" />
      <span className="busy-text" data-tip={label}>{label}</span>
    </span>
  );
}
