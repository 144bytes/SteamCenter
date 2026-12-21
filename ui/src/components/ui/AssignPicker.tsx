import { useState } from "react";
import { ActionButton } from "./Button";
import { Select } from "./Fields";

/** "Choose … / Assign" in a card's foot. With nothing left to choose the list is inactive, no line explains why. */
export function AssignPicker({ placeholder, options, label, onAssign }: {
  placeholder: string;
  options: { value: string; label: string }[];
  /** The same word in both cards that make the same link. */
  label: string;
  onAssign: (value: string) => Promise<unknown> | unknown;
}) {
  const [picked, setPicked] = useState("");
  // A choice linked meanwhile is no longer offered, and no longer the choice.
  const chosen = options.some((o) => o.value === picked) ? picked : "";
  return (
    <>
      <Select value={chosen} onChange={setPicked} disabled={!options.length} title={placeholder}
              options={[{ value: "", label: placeholder }, ...options]} />
      <ActionButton disabled={!chosen} onClick={async () => { await onAssign(chosen); setPicked(""); }}>
        {label}
      </ActionButton>
    </>
  );
}
