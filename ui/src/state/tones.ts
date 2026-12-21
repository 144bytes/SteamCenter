/** The dot colour of each state (drawn by the shared Status). */
import type { State } from "../api/types";
import type { Tone } from "../components/ui/Status";

export const STATE_TONE: Record<State, Tone> = {
  connected: "ok", connecting: "connecting", error: "err", idle: "idle",
};
