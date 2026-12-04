//! Achievements through the running Steam client, as Steam Achievement Manager does it: the program starts itself as
//! `SteamCenter.exe --stats <appid> <steamid>`, that copy connects to Steam as the game (platform/steamclient.rs),
//! asks for the account's stats of it and reads, unlocks or locks its achievements. One request per copy: it reads
//! the request (JSON) from its input, writes the answer (JSON) and ends, letting Steam go.
//!
//! Safer than SAM: the copy refuses to act unless Steam runs the game it was asked for and is signed in to the
//! account the program shows; it changes only the achievements named (no stats, no "reset all"), only those whose
//! state really differs, and an unlock counts only when Steam answers that it stored it.

use std::collections::HashMap;
use std::ffi::{c_char, c_void, CString};
use std::io::{Read, Write};
use std::os::windows::process::CommandExt;
use std::process::{Command, Stdio};
use std::time::{Duration, Instant};

use serde::{Deserialize, Serialize};
use windows::core::s;
use windows::Win32::System::Threading::CREATE_NO_WINDOW;

use super::idle::{EXIT_NO_STEAM, EXIT_NOT_RUNNING};
use super::steamclient::{method, text, Steam};
use crate::error::{msg, msg_detail, msg_param, Msg};

pub const STATS_ARG: &str = "--stats";
/// The Steam client is signed in to another account than the program.
const EXIT_OTHER_ACCOUNT: i32 = 4;
/// Steam refused: the answer says why.
const EXIT_FAILED: i32 = 5;
/// The whole request, Steam's answers included.
const LIMIT: Duration = Duration::from_secs(60);
/// One answer of Steam.
const ANSWER: Duration = Duration::from_secs(20);

/// Callback numbers: UserStatsReceived_t, UserStatsStored_t.
const STATS_RECEIVED: i32 = 1101;
const STATS_STORED: i32 = 1102;

/// ISteamUserStats013's methods (their places as SAM has them).
mod user_stats {
    pub const SET_ACHIEVEMENT: usize = 6;
    pub const CLEAR_ACHIEVEMENT: usize = 7;
    pub const GET_ACHIEVEMENT_AND_UNLOCK_TIME: usize = 8;
    pub const STORE_STATS: usize = 9;
    pub const GET_NUM_ACHIEVEMENTS: usize = 13;
    pub const GET_ACHIEVEMENT_NAME: usize = 14;
    pub const REQUEST_USER_STATS: usize = 15;
}
const ISTEAMUTILS_GET_APP_ID: usize = 9;
const ISTEAMUSER_GET_STEAM_ID: usize = 2;

#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
pub struct Request {
    pub unlock: Vec<String>,
    pub lock: Vec<String>,
}

/// An achievement as the account has it.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct State {
    pub id: String,
    pub achieved: bool,
    /// Unix time; 0 - not unlocked or unknown.
    pub unlock_time: u64,
}

#[derive(Default, Serialize, Deserialize)]
#[serde(default)]
struct Reply {
    states: Vec<State>,
    /// What failed: "app" (Steam runs another game), "request", "stats", "store", "unknown", "set", "interface".
    error: Option<String>,
    /// Steam's EResult, or the achievement.
    detail: Option<String>,
}

/// Run a request in a copy of the program. Off the window's thread: it waits for Steam.
pub fn run(appid: u32, steamid: &str, request: &Request) -> Result<Vec<State>, Msg> {
    let exe = std::env::current_exe().map_err(|e| msg_detail("err.stats", e))?;
    let mut child = Command::new(exe)
        .args([STATS_ARG, &appid.to_string(), steamid])
        .stdin(Stdio::piped())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW.0)
        .spawn()
        .map_err(|e| msg_detail("err.stats", e))?;
    let body = serde_json::to_vec(request).unwrap_or_default();
    if let Some(mut input) = child.stdin.take() {
        let _ = input.write_all(&body);
    }
    let mut output = child.stdout.take();
    let reader = std::thread::spawn(move || {
        let mut text = String::new();
        if let Some(o) = output.as_mut() {
            let _ = o.read_to_string(&mut text);
        }
        text
    });
    let until = Instant::now() + LIMIT;
    let status = loop {
        match child.try_wait() {
            Ok(Some(status)) => break Some(status),
            Ok(None) if Instant::now() < until => std::thread::sleep(Duration::from_millis(100)),
            _ => {
                let _ = child.kill();
                let _ = child.wait();
                break None;
            }
        }
    };
    let text = reader.join().unwrap_or_default();
    let Some(status) = status else {
        log::warn!("achievements of {appid}: Steam did not answer in time");
        return Err(msg("err.stats_timeout"));
    };
    let reply: Reply = serde_json::from_str(&text).unwrap_or_default();
    match status.code() {
        Some(0) => Ok(reply.states),
        Some(EXIT_NO_STEAM) => Err(msg("err.steam_missing")),
        Some(EXIT_NOT_RUNNING) => Err(msg("err.steam_not_running")),
        Some(EXIT_OTHER_ACCOUNT) => Err(msg("err.stats_other_account")),
        code => {
            let what = reply.error.unwrap_or_else(|| format!("exit {code:?}"));
            let detail = reply.detail.unwrap_or_default();
            log::warn!("achievements of {appid}: {what} {detail}");
            Err(match (what.as_str(), detail.as_str()) {
                // EResult 2 (Fail) for stats: the account has no such game.
                ("stats", "2") => msg("err.stats_not_owned"),
                ("app", _) => msg("err.stats_app"),
                ("store", d) => msg_param("err.stats_store", "detail", d),
                (w, d) => msg_detail("err.stats", format!("{w} {d}").trim()),
            })
        }
    }
}

/// Steam's callbacks of the pipe, read the way the Steam API does.
#[repr(C)]
struct CallbackMsg {
    user: i32,
    id: i32,
    param: *const u8,
    size: i32,
}

type GetCallback = unsafe extern "C" fn(i32, *mut CallbackMsg, *mut i32) -> u8;
type FreeLastCallback = unsafe extern "C" fn(i32) -> u8;

struct Callbacks {
    pipe: i32,
    get: GetCallback,
    free: FreeLastCallback,
}

impl Callbacks {
    fn new(steam: &Steam) -> Option<Self> {
        let get = steam.export(s!("Steam_BGetCallback"))?;
        let free = steam.export(s!("Steam_FreeLastCallback"))?;
        type Export = unsafe extern "system" fn() -> isize;
        unsafe {
            Some(Self {
                pipe: steam.pipe,
                get: std::mem::transmute::<Export, GetCallback>(get),
                free: std::mem::transmute::<Export, FreeLastCallback>(free),
            })
        }
    }

    /// Forget the callbacks waiting: an old answer must not pass for the new one.
    fn drain(&self) {
        unsafe {
            let mut m = CallbackMsg { user: 0, id: 0, param: std::ptr::null(), size: 0 };
            let mut call = 0;
            while (self.get)(self.pipe, &mut m, &mut call) != 0 {
                (self.free)(self.pipe);
            }
        }
    }

    /// The EResult of the callback `id` about the game `appid` (its first fields: u64 game id, then the result).
    fn wait(&self, id: i32, appid: u32) -> Option<i32> {
        let until = Instant::now() + ANSWER;
        while Instant::now() < until {
            unsafe {
                let mut m = CallbackMsg { user: 0, id: 0, param: std::ptr::null(), size: 0 };
                let mut call = 0;
                while (self.get)(self.pipe, &mut m, &mut call) != 0 {
                    let mut found = None;
                    if m.id == id && !m.param.is_null() && m.size >= 12 {
                        let game = std::ptr::read_unaligned(m.param as *const u64);
                        let result = std::ptr::read_unaligned(m.param.add(8) as *const i32);
                        // A game id of an app: the appid in its low 24 bits.
                        if game & 0xFF_FFFF == appid as u64 {
                            found = Some(result);
                        }
                    }
                    (self.free)(self.pipe);
                    if found.is_some() {
                        return found;
                    }
                }
            }
            std::thread::sleep(Duration::from_millis(50));
        }
        None
    }
}

enum Fail {
    Exit(i32),
    Reply(&'static str, String),
}

fn fail(what: &'static str, detail: impl ToString) -> Fail {
    Fail::Reply(what, detail.to_string())
}

/// The copy itself: `args` - [exe, --stats, appid, steamid]. Returns the exit code.
pub fn child(args: &[String]) -> i32 {
    let (Some(appid), Some(steamid)) = (args.get(2).and_then(|a| a.parse::<u32>().ok()), args.get(3).and_then(|s| s.parse::<u64>().ok()))
    else {
        return 1;
    };
    let mut input = String::new();
    let _ = std::io::stdin().read_to_string(&mut input);
    let Ok(request) = serde_json::from_str::<Request>(&input) else { return 1 };
    let (code, reply) = match work(appid, steamid, &request) {
        Ok(states) => (0, Reply { states, ..Default::default() }),
        Err(Fail::Exit(code)) => (code, Reply::default()),
        Err(Fail::Reply(what, detail)) => (EXIT_FAILED, Reply { error: Some(what.into()), detail: Some(detail), ..Default::default() }),
    };
    let mut out = std::io::stdout();
    let _ = out.write_all(&serde_json::to_vec(&reply).unwrap_or_default());
    let _ = out.flush();
    code
}

fn work(appid: u32, steamid: u64, request: &Request) -> Result<Vec<State>, Fail> {
    let steam = Steam::connect(appid).map_err(Fail::Exit)?;
    unsafe {
        // Steam took this copy for the game asked for.
        let utils = steam.utils(c"SteamUtils005").ok_or_else(|| fail("interface", "SteamUtils005"))?;
        let app_id: unsafe extern "system" fn(*mut c_void) -> u32 = method(utils, ISTEAMUTILS_GET_APP_ID);
        let running = app_id(utils);
        if running != appid {
            return Err(fail("app", running));
        }
        // The client is signed in to the account the program shows: nothing is changed on another one.
        let user = steam.user_iface(c"SteamUser012").ok_or_else(|| fail("interface", "SteamUser012"))?;
        let steam_id: unsafe extern "system" fn(*mut c_void, *mut u64) -> *mut u64 = method(user, ISTEAMUSER_GET_STEAM_ID);
        let mut signed_in = 0u64;
        steam_id(user, &mut signed_in);
        if signed_in != steamid {
            return Err(Fail::Exit(EXIT_OTHER_ACCOUNT));
        }
        let stats = steam
            .user_stats(c"STEAMUSERSTATS_INTERFACE_VERSION013")
            .ok_or_else(|| fail("interface", "STEAMUSERSTATS_INTERFACE_VERSION013"))?;
        let callbacks = Callbacks::new(&steam).ok_or_else(|| fail("interface", "callbacks"))?;

        callbacks.drain();
        let request_stats: unsafe extern "system" fn(*mut c_void, u64) -> u64 = method(stats, user_stats::REQUEST_USER_STATS);
        if request_stats(stats, steamid) == 0 {
            return Err(fail("request", ""));
        }
        match callbacks.wait(STATS_RECEIVED, appid) {
            Some(1) => {}
            Some(result) => return Err(fail("stats", result)),
            None => return Err(fail("stats", "no answer")),
        }
        let states = read_states(stats);
        if request.unlock.is_empty() && request.lock.is_empty() {
            return Ok(states);
        }

        let now: HashMap<&str, bool> = states.iter().map(|s| (s.id.as_str(), s.achieved)).collect();
        let set: unsafe extern "system" fn(*mut c_void, *const c_char) -> u8 = method(stats, user_stats::SET_ACHIEVEMENT);
        let clear: unsafe extern "system" fn(*mut c_void, *const c_char) -> u8 = method(stats, user_stats::CLEAR_ACHIEVEMENT);
        let mut changed = 0;
        for (ids, unlock) in [(&request.unlock, true), (&request.lock, false)] {
            for id in ids {
                // Only what Steam itself lists for the game, and only a real change.
                let achieved = *now.get(id.as_str()).ok_or_else(|| fail("unknown", id))?;
                if achieved == unlock {
                    continue;
                }
                let name = CString::new(id.as_str()).map_err(|_| fail("unknown", id))?;
                let done = if unlock { set(stats, name.as_ptr()) } else { clear(stats, name.as_ptr()) };
                if done == 0 {
                    return Err(fail("set", id));
                }
                changed += 1;
            }
        }
        if changed > 0 {
            callbacks.drain();
            let store: unsafe extern "system" fn(*mut c_void) -> u8 = method(stats, user_stats::STORE_STATS);
            if store(stats) == 0 {
                return Err(fail("store", "refused"));
            }
            match callbacks.wait(STATS_STORED, appid) {
                Some(1) => {}
                Some(result) => return Err(fail("store", result)),
                None => return Err(fail("store", "no answer")),
            }
        }
        Ok(read_states(stats))
    }
}

/// Every achievement the client lists for the game, with its state.
unsafe fn read_states(stats: *mut c_void) -> Vec<State> {
    let count: unsafe extern "system" fn(*mut c_void) -> u32 = method(stats, user_stats::GET_NUM_ACHIEVEMENTS);
    let name: unsafe extern "system" fn(*mut c_void, u32) -> *const c_char = method(stats, user_stats::GET_ACHIEVEMENT_NAME);
    let get: unsafe extern "system" fn(*mut c_void, *const c_char, *mut u8, *mut u32) -> u8 =
        method(stats, user_stats::GET_ACHIEVEMENT_AND_UNLOCK_TIME);
    let n = count(stats).min(10_000);
    let mut states = Vec::with_capacity(n as usize);
    for i in 0..n {
        let p = name(stats, i);
        let Some(id) = text(p).filter(|s| !s.is_empty()) else { continue };
        let (mut achieved, mut time) = (0u8, 0u32);
        if get(stats, p, &mut achieved, &mut time) != 0 {
            states.push(State { id, achieved: achieved != 0, unlock_time: if achieved != 0 { time as u64 } else { 0 } });
        }
    }
    states
}
