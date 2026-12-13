/** Data provided by the app's Rust side (over Tauri IPC, no HTTP). Times are unix seconds, play time is minutes. */

import type { Lang } from "../i18n";

/** States drawn by `Status`: the Steam sign-in. */
export type State = "idle" | "connecting" | "connected" | "error";

export interface Settings {
  language: Lang;
  close_to_tray: boolean;
  auto_update: boolean;
  /** Card idling leaves out games with Valve Anti-Cheat. */
  skip_vac: boolean;
}

export interface CardGame {
  appid: number;
  name: string;
  /** Card drops left. */
  cards: number;
  hours: number;
  vac: boolean;
  private: boolean;
  image: string;
}

/** Idling for trading cards ("turbo"). */
export interface Idle {
  running: boolean;
  phase: "" | "loading" | "starting" | "together" | "closing" | "pause" | "solo" | "stopping";
  /** When the phase ends; 0 - no set end. */
  phase_ends: number;
  /** The games running now. */
  active: number[];
  /** The games with drops left, as last read. */
  games: CardGame[];
  loaded: boolean;
  /** When `games` was read (unix time). */
  loaded_at: number;
  /** The last reading found the Steam Community not signed in. */
  community_needed: boolean;
  cycle: number;
}

export interface Account {
  steamid: string;
  name: string;
  avatar: string;
  /** When the sign-in expires; 0 - it has to be renewed. */
  expires: number;
}

export interface Snapshot {
  version: string;
  settings: Settings;
  account: Account | null;
  /** The Steam sign-in window is open (or the sign-in is being renewed unseen). */
  signing_in: boolean;
  /** An operation changing the account is running. */
  job: "library" | "wishlist" | "friends" | null;
  idle: Idle;
  /** Games started by hand from the library. */
  playing: { appid: number; since: number }[];
  /** This start may check for updates by itself (not right after an update, not a debug build). */
  update_on_start: boolean;
}

export interface LogLine {
  ts: string;
  level: "INFO" | "WARNING" | "ERROR";
  module: string;
  message: string;
}

export interface Progress { done: number; total: number }

export interface Game {
  appid: number;
  name: string;
  icon: string;
  playtime: number;
  last_played: number;
  private: boolean;
  /** A game, not a tool (servers, SDKs, editors have no name anywhere and show as "App <id>"). */
  game: boolean;
  /** The game has community stats (achievements among them). */
  stats: boolean;
  /** How many achievements it has: only in the Achievements page's list. */
  achievements?: number;
}

/** An achievement as the account has it, with its name and picture from the game's schema. */
export interface Achievement {
  id: string;
  name: string;
  description: string;
  icon: string;
  achieved: boolean;
  /** Unix time; 0 - not unlocked or unknown. */
  unlock_time: number;
  hidden: boolean;
  /** Only the game's servers may set it: not changed here. */
  protected: boolean;
}

export interface Achievements {
  appid: number;
  achievements: Achievement[];
  /** The schema was read: changes need it. */
  schema: boolean;
}

export interface Backup { name: string; created: number; count: number }


/** A Steam profile: one's own or a friend's. */
export interface Person {
  steamid: string;
  name: string;
  profile_url: string;
  avatar: string;
  visibility: "public" | "friends" | "private";
  created: number;
  online: boolean;
  /** When last seen online; 0 - Steam doesn't say. */
  last_online: number;
}

export interface Session {
  id: string;
  description: string;
  platform: "client" | "browser" | "mobile" | "unknown";
  logged_in: boolean;
  /** The session this program signed in with. */
  current: boolean;
  first_seen: Seen | null;
  last_seen: Seen | null;
}

export interface Seen { time: number; ip: string; place: string }

/** A running program, for the Memory page. */
export interface ProcessInfo { pid: number; name: string }

/** How a number is kept in memory: whole numbers of 2, 4 and 8 bytes, float, double. */
export type MemKind = "i16" | "i32" | "i64" | "f32" | "f64";

/** A place holding the searched number, as `kind`; `value` - what it holds now (null - no longer readable). */
export interface MemFind { address: number; kind: MemKind; value: string | null }

/** The search under way: how many places still hold the number, and those places when there are few. */
export interface MemScan { pid: number; found: number; finds: MemFind[] }

export interface Profile {
  summary: Person;
  level: number;
  recent: { appid: number; name: string; icon: string; playtime_2weeks: number; playtime: number }[];
}

export type ItemKind = "background" | "mini_background" | "avatar_frame" | "animated_avatar";

export interface Appearance {
  slots: {
    kind: ItemKind;
    /** The worn item's id; empty - none. */
    equipped: string;
    items: { id: string; name: string; image: string; appid: number }[];
  }[];
  themes: { id: string; title: string }[];
  /** Empty - the default theme. */
  theme: string;
}

export interface WishItem {
  appid: number;
  name: string;
  image: string;
  added: number;
  priority: number;
}
