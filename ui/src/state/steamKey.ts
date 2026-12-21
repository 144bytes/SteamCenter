import type { Snapshot } from "../api/types";

/** The account and language Steam data belongs to: part of every key, so another account reads anew. */
export function steamKey(s: Snapshot): string {
  return `${s.account?.steamid ?? ""}/${s.settings.language}`;
}
