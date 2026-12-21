//! Collecting trading cards - the cycle of the fast mode of Idle Master Extended: up to 30 games are started at once
//! and run together for about 5 minutes, then are closed at once; after a 5 second pause each of them runs alone for
//! about 5 seconds (starting a game is what makes Steam check for a drop), one right after another. Then the badges
//! are read again and the cycle repeats with the games that still have drops, until none do or the user stops it.
//! Every wait is a little different each time, and a game ends the way a game does (it lets Steam go), not killed.
//!
//! The games "run" as copies of this program (platform/idle.rs); the Steam client must be running and signed in to
//! the same account. Games with Valve Anti-Cheat are left out when the setting says so, private games while they are
//! private (Steam gives no cards for them).

use std::collections::HashMap;
use std::process::Child;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use serde::Serialize;
use steamcenter_steam::{capsule_url, now};
use tauri::{AppHandle, Manager};

use crate::error::{msg, steam, Msg};
use crate::platform::idle::{self as process, end, EXIT_NO_STEAM, EXIT_NOT_RUNNING};
use crate::platform::badges::{self, Badges};
use crate::platform::login;
use crate::services::account::client;
use crate::state::{notice, notify, Shared};

/// Games at once (Steam's own limit is 32).
const MAX_GAMES: usize = 30;
/// The ranges the waits are chosen from, each time anew.
type Range = (Duration, Duration);
const fn secs(min: u64, max: u64) -> Range {
    (Duration::from_secs(min), Duration::from_secs(max))
}
const TOGETHER: Range = secs(5 * 60 - 5, 5 * 60 + 5);
/// After the games running together are closed.
const PAUSE: Range = secs(5, 6);
/// One game alone, after its start check: about 5 seconds alone in all.
const SOLO: Range = (Duration::from_millis(2000), Duration::from_millis(2500));
/// Between two games alone.
const SOLO_GAP: Range = (Duration::from_millis(200), Duration::from_millis(500));
/// Before the badges are read again for the next cycle.
const CYCLE_REST: Range = secs(2, 4);
/// How long a started copy gets to connect to Steam before its failure counts.
const START_CHECK: Duration = Duration::from_secs(3);

#[derive(Debug, Clone, Serialize)]
pub struct CardView {
    pub appid: u32,
    pub name: String,
    pub cards: u32,
    pub hours: f64,
    pub vac: bool,
    pub private: bool,
    pub image: String,
}

/// What the Cards page shows.
#[derive(Debug, Clone, Default, Serialize)]
pub struct IdleState {
    pub running: bool,
    /// "loading" (reading the badges), "starting" (the games start and get their start check), "together", "closing"
    /// (the games are being closed), "pause", "solo", "stopping" (stopped: the games are being closed); empty - not
    /// running.
    pub phase: &'static str,
    /// When the phase ends (unix time); 0 - no set end.
    pub phase_ends: u64,
    /// The games running now.
    pub active: Vec<u32>,
    /// The games with drops left, as last read.
    pub games: Vec<CardView>,
    /// Whether `games` was read at all.
    pub loaded: bool,
    /// When `games` was read (unix time).
    pub loaded_at: u64,
    /// The last reading found the Steam Community not signed in (the Cards page offers its sign-in).
    pub community_needed: bool,
    pub cycle: u32,
}

static STOP: AtomicBool = AtomicBool::new(false);
/// The running copies and their games.
static CHILDREN: Mutex<Vec<(u32, Child)>> = Mutex::new(Vec::new());
/// Whether a game uses VAC, asked once per run of the program.
static VAC: Mutex<Option<HashMap<u32, bool>>> = Mutex::new(None);

fn vac(appid: u32) -> bool {
    if let Some(v) = VAC.lock().unwrap().as_ref().and_then(|m| m.get(&appid)) {
        return *v;
    }
    let v = steamcenter_steam::has_vac(appid).unwrap_or_else(|e| {
        log::warn!("VAC of {appid} unknown: {e}");
        false
    });
    VAC.lock().unwrap().get_or_insert_with(HashMap::new).insert(appid, v);
    std::thread::sleep(Duration::from_millis(250));
    v
}

/// Read the badges: the games with drops left (and whether each uses VAC). Off the window's thread.
pub fn load(app: &AppHandle) -> Result<Vec<CardView>, Msg> {
    if app.state::<Shared>().lock().unwrap().account.is_none() {
        return Err(msg("err.signed_out"));
    }
    let rows = match badges::read(app)? {
        Badges::Rows(rows) => rows,
        Badges::SignedOut => {
            // The badges are the community's: it has a sign-in of its own.
            app.state::<Shared>().lock().unwrap().idle.community_needed = true;
            notify(app);
            login::open_community(app)?;
            return Err(msg("err.community_sign_in"));
        }
    };
    // Unknown: none is marked private.
    let private = client(&app.state::<Shared>()).and_then(|c| c.private_apps().map_err(steam)).unwrap_or_else(|m| {
        log::warn!("private games unknown: {}", m.code);
        Default::default()
    });
    let found = steamcenter_steam::card_games(&rows);
    // Newer games have their pictures only at the addresses the store gives.
    let ids: Vec<u32> = found.iter().map(|g| g.appid).collect();
    let store = match client(&app.state::<Shared>()) {
        Ok(c) if !ids.is_empty() => c.store_items(&ids).unwrap_or_else(|e| {
            log::warn!("no store pictures for the card games: {e}");
            Default::default()
        }),
        _ => Default::default(),
    };
    let mut games: Vec<CardView> = found
        .into_iter()
        .map(|g| CardView {
            vac: vac(g.appid),
            private: private.contains(&g.appid),
            image: store.get(&g.appid).map(|i| i.capsule.clone()).filter(|u| !u.is_empty()).unwrap_or_else(|| capsule_url(g.appid)),
            appid: g.appid,
            name: g.name,
            cards: g.cards,
            hours: g.hours,
        })
        .collect();
    games.sort_by(|a, b| b.cards.cmp(&a.cards).then_with(|| a.name.to_lowercase().cmp(&b.name.to_lowercase())));
    let state = app.state::<Shared>();
    let mut s = state.lock().unwrap();
    s.idle.games = games.clone();
    s.idle.loaded = true;
    s.idle.loaded_at = now();
    s.idle.community_needed = false;
    drop(s);
    notify(app);
    Ok(games)
}

pub fn start(app: &AppHandle) -> Result<(), Msg> {
    if process::steam_dir().is_none() {
        return Err(msg("err.steam_missing"));
    }
    let state = app.state::<Shared>();
    let mut s = state.lock().unwrap();
    if s.idle.running {
        return Ok(());
    }
    s.idle.running = true;
    s.idle.phase = "loading";
    s.idle.cycle = 0;
    drop(s);
    STOP.store(false, Ordering::SeqCst);
    log::info!("card idling started");
    notify(app);
    let app = app.clone();
    std::thread::spawn(move || {
        let result = run(&app);
        close_games(&app, "stopping");
        let state = app.state::<Shared>();
        let mut s = state.lock().unwrap();
        s.idle.running = false;
        s.idle.phase = "";
        s.idle.phase_ends = 0;
        s.idle.active.clear();
        drop(s);
        match result {
            Ok(true) => {
                log::info!("card idling finished: no drops left");
                notice(&app, "ok", msg("cards.done"));
            }
            Ok(false) => log::info!("card idling stopped"),
            Err(m) => {
                log::warn!("card idling stopped: {}", m.code);
                notice(&app, "err", m);
            }
        }
        notify(&app);
    });
    Ok(())
}

/// Stop idling: the loop ends at its next check and closes the games (the Cards page shows "stopping").
pub fn stop() {
    STOP.store(true, Ordering::SeqCst);
}

/// Stop idling and close every game at once: the program is quitting.
pub fn stop_now() {
    STOP.store(true, Ordering::SeqCst);
    let mut children: Vec<Child> = CHILDREN.lock().unwrap().drain(..).map(|(_, c)| c).collect();
    // All asked first, so they end together.
    for c in &mut children {
        drop(c.stdin.take());
    }
    for c in children {
        end(c, Duration::from_secs(2));
    }
}

/// Close the running games at once, as `phase` (they show as running until closed).
fn close_games(app: &AppHandle, name: &'static str) {
    let mut children: Vec<(u32, Child)> = CHILDREN.lock().unwrap().drain(..).collect();
    // Empty: none running (or a quit closed them at once).
    if children.is_empty() {
        return;
    }
    phase(app, name, Duration::ZERO, children.iter().map(|(a, _)| *a).collect());
    // All asked first, so they end together.
    for (_, c) in &mut children {
        drop(c.stdin.take());
    }
    let n = children.len();
    for (_, c) in children {
        end(c, Duration::from_secs(5));
    }
    log::info!("idling: closed {n} games");
    phase(app, name, Duration::ZERO, Vec::new());
}

fn running() -> Vec<u32> {
    CHILDREN.lock().unwrap().iter().map(|(a, _)| *a).collect()
}

fn phase(app: &AppHandle, name: &'static str, length: Duration, active: Vec<u32>) {
    let state = app.state::<Shared>();
    let mut s = state.lock().unwrap();
    s.idle.phase = name;
    s.idle.phase_ends = if length.is_zero() { 0 } else { now() + length.as_secs() };
    s.idle.active = active;
    drop(s);
    notify(app);
}

/// Wait, or less if stopped meanwhile; false - stopped.
fn wait(length: Duration) -> bool {
    let end = Instant::now() + length;
    while Instant::now() < end {
        if STOP.load(Ordering::SeqCst) {
            return false;
        }
        std::thread::sleep(Duration::from_millis(250));
    }
    !STOP.load(Ordering::SeqCst)
}

/// A time in the range, chosen anew each time: nothing happens on an even beat.
fn jitter((min, max): (Duration, Duration)) -> Duration {
    static SEED: AtomicU64 = AtomicU64::new(0);
    let mut x = SEED.load(Ordering::Relaxed);
    if x == 0 {
        x = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map_or(1, |d| d.as_nanos() as u64) | 1;
    }
    // xorshift64
    x ^= x << 13;
    x ^= x >> 7;
    x ^= x << 17;
    SEED.store(x, Ordering::Relaxed);
    let span = max.saturating_sub(min).as_millis() as u64;
    min + Duration::from_millis(if span == 0 { 0 } else { x % (span + 1) })
}

/// Start one game. Ok(false) - its copy ended at once (the game is left out); an error - Steam itself can't be
/// reached, which no other game will change.
fn start_game(appid: u32) -> Result<bool, Msg> {
    let mut c = match process::spawn(appid) {
        Ok(c) => c,
        Err(e) => {
            log::warn!("could not start idling {appid}: {e}");
            return Ok(false);
        }
    };
    // Stopped meanwhile: it is still running, the closing takes it.
    let stopped = !wait(START_CHECK);
    if !stopped {
        if let Ok(Some(status)) = c.try_wait() {
            return match status.code() {
                Some(EXIT_NO_STEAM) => Err(msg("err.steam_missing")),
                Some(EXIT_NOT_RUNNING) => Err(msg("err.steam_not_running")),
                code => {
                    log::warn!("idling {appid} ended at once (exit {code:?})");
                    Ok(false)
                }
            };
        }
    }
    CHILDREN.lock().unwrap().push((appid, c));
    Ok(true)
}

/// Start the games at once, then give them the start check together: the copies that ended at once are left out.
/// Ok(false) - stopped meanwhile (the closing takes the running ones); an error - Steam itself can't be reached.
fn start_games(app: &AppHandle, appids: &[u32]) -> Result<bool, Msg> {
    if STOP.load(Ordering::SeqCst) {
        return Ok(false);
    }
    for &appid in appids {
        match process::spawn(appid) {
            Ok(c) => CHILDREN.lock().unwrap().push((appid, c)),
            Err(e) => log::warn!("could not start idling {appid}: {e}"),
        }
    }
    phase(app, "starting", Duration::ZERO, running());
    if !wait(START_CHECK) {
        return Ok(false);
    }
    let mut failed = None;
    CHILDREN.lock().unwrap().retain_mut(|(appid, c)| match c.try_wait() {
        Ok(Some(status)) => {
            match status.code() {
                Some(EXIT_NO_STEAM) => failed = Some("err.steam_missing"),
                Some(EXIT_NOT_RUNNING) => failed = Some("err.steam_not_running"),
                code => log::warn!("idling {appid} ended at once (exit {code:?})"),
            }
            false
        }
        _ => true,
    });
    if let Some(code) = failed {
        return Err(msg(code));
    }
    if CHILDREN.lock().unwrap().is_empty() {
        return Err(msg("err.idle_failed"));
    }
    Ok(true)
}

/// The idling loop. Ok(true) - no drops left, Ok(false) - stopped.
fn run(app: &AppHandle) -> Result<bool, Msg> {
    loop {
        if app.state::<Shared>().lock().unwrap().idle.cycle > 0 {
            let rest = jitter(CYCLE_REST);
            phase(app, "pause", rest, Vec::new());
            if !wait(rest) {
                return Ok(false);
            }
        }
        phase(app, "loading", Duration::ZERO, Vec::new());
        let skip_vac = app.state::<Shared>().lock().unwrap().settings.skip_vac;
        let games: Vec<u32> = load(app)?.iter().filter(|g| g.cards > 0 && !g.private && !(skip_vac && g.vac)).map(|g| g.appid).collect();
        if games.is_empty() {
            return Ok(true);
        }
        let games: Vec<u32> = games.into_iter().take(MAX_GAMES).collect();
        if STOP.load(Ordering::SeqCst) {
            return Ok(false);
        }
        let cycle = {
            let state = app.state::<Shared>();
            let mut s = state.lock().unwrap();
            s.idle.cycle += 1;
            s.idle.cycle
        };
        log::info!("idling cycle {cycle}: {} games together", games.len());
        if !start_games(app, &games)? {
            return Ok(false);
        }
        let together = jitter(TOGETHER);
        phase(app, "together", together, running());
        if !wait(together) {
            return Ok(false);
        }
        close_games(app, "closing");
        let pause = jitter(PAUSE);
        phase(app, "pause", pause, Vec::new());
        if !wait(pause) {
            return Ok(false);
        }
        for (i, &appid) in games.iter().enumerate() {
            if !start_game(appid)? {
                continue;
            }
            let solo = jitter(SOLO);
            phase(app, "solo", solo, vec![appid]);
            if !wait(solo) {
                return Ok(false);
            }
            close_games(app, "closing");
            if i + 1 < games.len() {
                let gap = jitter(SOLO_GAP);
                phase(app, "pause", gap, Vec::new());
                if !wait(gap) {
                    return Ok(false);
                }
            }
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn waits_vary_within_their_range() {
        let picks: Vec<Duration> = (0..200).map(|_| jitter(SOLO)).collect();
        assert!(picks.iter().all(|d| (SOLO.0..=SOLO.1).contains(d)));
        assert!(picks.iter().any(|d| *d != picks[0]));
        assert_eq!(jitter(secs(7, 7)), Duration::from_secs(7));
    }
}
