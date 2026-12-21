import { interfaceLanguage } from "../i18n/translator";
/** Made-up data for `npm run dev` in a browser, without the Rust side (not in the exe build). `?signedout` in the
 *  address - no one signed in; `?slow` - every answer takes 2 seconds; `?fail` - Steam refuses every read, `?fail=again` -
 *  every read but the first of each kind. */
import type { Achievement, CardGame, Game, Person, Settings, Snapshot } from "../api/types";

const params = new URLSearchParams(window.location.search);
const DAY = 86_400;
const now = Math.floor(Date.now() / 1000);
const pic = (appid: number) => `https://cdn.cloudflare.steamstatic.com/steam/apps/${appid}/capsule_184x69.jpg`;

const settings: Settings = { language: interfaceLanguage(), close_to_tray: false, auto_update: true, skip_vac: true };

const cards: CardGame[] = [
  { appid: 1, name: "Buckshot Roulette", cards: 5, hours: 3.1, vac: false, private: false, image: pic(2835570) },
  { appid: 2, name: "Last Pirates: Die Together", cards: 4, hours: 2.9, vac: false, private: false, image: "" },
  { appid: 3, name: "Leaf it Alone", cards: 4, hours: 2.8, vac: false, private: true, image: "" },
  { appid: 4, name: "Mirror's Edge", cards: 3, hours: 1.7, vac: false, private: false, image: pic(17410) },
  { appid: 5, name: "Counter-Strike 2", cards: 3, hours: 140.2, vac: true, private: false, image: pic(730) },
  { appid: 6, name: "Tomb Raider I-III Remastered Starring Lara Croft", cards: 3, hours: 1.4, vac: false, private: false, image: pic(2478970) },
  { appid: 7, name: "Dead Space 2", cards: 2, hours: 1.0, vac: false, private: false, image: pic(47780) },
];

const snapshot: Snapshot = {
  version: "dev",
  settings,
  account: params.has("signedout") ? null : { steamid: "76561190000000001", name: "DemoUser", expires: now + 200 * DAY },
  signing_in: false,
  job: null,
  idle: {
    running: false, phase: "", phase_ends: 0, active: [], games: params.get("fail") === "" ? [] : cards,
    loaded: params.get("fail") !== "", loaded_at: params.has("fail") ? 1 : now,
    community_needed: false, cycle: 0,
  },
  playing: [{ appid: 1001, since: now - 25 * 60 }],
  update_on_start: false,
};

const names = [
  "Portal 2", "Half-Life 2", "Mirror's Edge", "Dead Space 2", "Detroit: Become Human", "Terraria", "Stardew Valley",
  "Hollow Knight", "Celeste", "Hades", "DOOM Eternal", "The Witcher 3: Wild Hunt", "Disco Elysium", "Inside", "Limbo",
  "Outer Wilds", "Factorio", "RimWorld", "Slay the Spire", "Cuphead", "A Game With a Very Long Name That Does Not Fit In One Line At All",
];
const games: Game[] = [
  ...names.map((name, i) => ({
    appid: 1000 + i, name, icon: "", playtime: (i * 397) % 5000, last_played: i % 4 ? now - i * 9 * DAY : 0,
    private: i % 5 === 0, game: true, stats: i % 6 !== 5, achievements: i % 6 === 5 ? 0 : 10 + i * 3,
  })),
  // Tools in the library (servers, SDKs): no name anywhere.
  ...[1017430, 1205440, 1259490].map((appid) => ({
    appid, name: `App ${appid}`, icon: "", playtime: 0, last_played: 0, private: true, game: false, stats: true,
  })),
];

const achievements: Achievement[] = Array.from({ length: 14 }, (_, i) => ({
  id: `ACH_${i}`, name: `Достижение номер ${i + 1}`, description: i === 3 ? "" : `Описание достижения ${i + 1}, иногда довольно длинное, чтобы проверить, как оно обрезается в строке`,
  icon: "", achieved: i % 3 === 0, unlock_time: i % 3 === 0 ? now - i * DAY : 0, hidden: i % 5 === 4, protected: i === 7,
}));

const friends: Person[] = Array.from({ length: 12 }, (_, i) => ({
  steamid: `7656119000000${1000 + i}`, name: i === 4 ? "Очень длинное имя пользователя, которое не помещается" : `Friend ${i + 1}`,
  profile_url: "", avatar: "", visibility: "public", created: now - 3000 * DAY, online: i % 4 === 0,
  last_online: i % 4 === 0 ? now : now - i * 60 * DAY,
}));

const wait = () => new Promise((r) => setTimeout(r, params.has("slow") ? 2000 : 150));

/** The Memory page: the money of a game, found again after it changed. */
let memStep = 0;
const memMoney = [
  { address: 0x7ff6a2c41b30, kind: "i32", value: "2350" }, { address: 0x1f4e3a0c218, kind: "f64", value: "2350" },
  { address: 0x1f4e9b77f04, kind: "f32", value: "2350.25" },
];
const memView = (pid: unknown) => {
  if (memStep === 0) return { pid, found: 18342, finds: [] };
  const finds = memMoney.slice(0, memStep === 1 ? 3 : 1).map((m) => ({ ...m }));
  return { pid, found: finds.length, finds };
};

const READS = /^(get_(library|achievement|profile|appearance|friends|sessions|wishlist)|list_backups|load_cards)/;
// The card list is there from the start: its first read already comes after it.
const answered = new Set(["load_cards"]);

export async function demoCall(cmd: string, args?: Record<string, unknown>): Promise<unknown> {
  await wait();
  if (params.has("fail") && READS.test(cmd)) {
    if (params.get("fail") !== "again" || answered.has(cmd)) throw { code: "err.session_expired" };
    answered.add(cmd);
  }
  switch (cmd) {
    case "get_state": return structuredClone(snapshot);
    case "save_settings": Object.assign(settings, args?.settings); return null;
    case "get_library": return games.filter((g) => g.stats || g.private).map(({ achievements: _, ...g }) => g);
    case "get_achievement_games": return games.filter((g) => (g.achievements ?? 0) > 0);
    case "get_achievements": return { appid: args?.appid, achievements, schema: true };
    case "set_achievements": {
      const unlock = args?.unlock as string[];
      const lock = args?.lock as string[];
      for (const a of achievements) {
        if (unlock.includes(a.id)) { a.achieved = true; a.unlock_time = now; }
        if (lock.includes(a.id)) { a.achieved = false; a.unlock_time = 0; }
      }
      return { appid: args?.appid, achievements, schema: true };
    }
    case "set_private": {
      const ids = args?.appids as number[];
      for (const g of [...games, ...snapshot.idle.games]) if (ids.includes(g.appid)) g.private = args?.private as boolean;
      return ids.length;
    }
    case "list_backups": return [{ name: "b1", created: now - 2 * DAY, count: 4 }, { name: "b2", created: now - 9 * DAY, count: 3 }];
    case "get_profile": return {
      summary: { ...friends[0], name: "DemoUser", visibility: "public" }, level: 42,
      recent: games.slice(0, 3).map((g) => ({ appid: g.appid, name: g.name, icon: "", playtime_2weeks: 125, playtime: g.playtime })),
    };
    case "get_appearance": return {
      slots: [
        { kind: "background", equipped: "1", items: [{ id: "1", name: "Ночной город", image: "", appid: 1 }, { id: "2", name: "Лес", image: "", appid: 2 }] },
        { kind: "mini_background", equipped: "", items: [] },
        { kind: "avatar_frame", equipped: "", items: [{ id: "3", name: "Рамка", image: "", appid: 3 }] },
        { kind: "animated_avatar", equipped: "", items: [] },
      ],
      themes: [{ id: "Summer", title: "Лето" }, { id: "Cosmic", title: "Космос" }],
      theme: "",
    };
    case "get_friends": return friends;
    case "mem_processes": return [
      { pid: 4120, name: "FarCry5.exe" }, { pid: 1188, name: "explorer.exe" }, { pid: 7304, name: "steam.exe" },
    ];
    case "mem_scan":
      // The first search finds thousands; the next ones narrow them down to the money.
      memStep = args?.next ? memStep + 1 : 0;
      return memView(args?.pid);
    case "mem_values": return memView(args?.pid);
    case "mem_write": {
      const f = memMoney.find((m) => m.address === args?.address);
      if (f) f.value = String(args?.value).replace(",", ".");
      return memView(args?.pid);
    }
    case "get_sessions": return [
      { id: "1", description: "SteamCenter", platform: "browser", logged_in: true, current: true,
        first_seen: { time: now - 30 * DAY, ip: "10.0.0.1", place: "Berlin, DE" }, last_seen: { time: now, ip: "10.0.0.1", place: "Berlin, DE" } },
      { id: "2", description: "DESKTOP-1234", platform: "client", logged_in: true, current: false,
        first_seen: { time: now - 300 * DAY, ip: "10.0.0.2", place: "Berlin, DE" }, last_seen: { time: now - DAY, ip: "10.0.0.2", place: "Berlin, DE" } },
      { id: "3", description: "Pixel 8", platform: "mobile", logged_in: false, current: false, first_seen: null, last_seen: null },
    ];
    case "get_wishlist": return games.slice(0, 8).map((g, i) => ({ appid: g.appid, name: g.name, image: "", added: now - i * 40 * DAY, priority: i < 3 ? i + 1 : 0 }));
    case "get_free_games": return games.filter((_, i) => i % 4 === 1).map((g) => g.appid);
    case "idle_start": snapshot.idle.running = true; snapshot.idle.phase = "together"; snapshot.idle.phase_ends = now + 600; snapshot.idle.active = [1, 2, 3]; snapshot.idle.cycle = 1; return null;
    case "idle_stop": snapshot.idle.running = false; snapshot.idle.phase = ""; snapshot.idle.active = []; return null;
    case "play_start": snapshot.playing.push({ appid: args?.appid as number, since: now }); return null;
    case "play_stop": snapshot.playing = snapshot.playing.filter((p) => p.appid !== args?.appid); return null;
    case "play_stop_all": snapshot.playing = []; return null;
    case "check_update": return null;
    case "get_logs": return [
      { ts: "15:42:01", level: "INFO", module: "main", message: "SteamCenter dev started" },
      { ts: "15:42:07", level: "INFO", module: "idle", message: "idling cycle 1: 6 games together" },
      { ts: "15:45:00", level: "WARNING", module: "steam", message: "no store names for 3 private apps: network: timed out" },
      { ts: "15:46:12", level: "ERROR", module: "stats", message: "achievements of 400: Steam did not answer" },
    ];
    default: return null;
  }
}
