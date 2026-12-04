//! Games started by hand from the library: each "runs" for Steam (play time, card drops) until it is stopped here,
//! Steam lets it go, or the program quits. Nothing else happens on its own: no badges are read, no cycles - what
//! to do with it is the user's call. Only the "running" itself (platform/idle.rs) is shared with card collecting;
//! the two know nothing of each other.

use std::process::Child;
use std::sync::Mutex;
use std::time::Duration;

use serde::Serialize;
use steamcenter_steam::now;
use tauri::{AppHandle, Manager};

use crate::error::{msg, Msg};
use crate::platform::idle::{self as process, end, EXIT_NO_STEAM, EXIT_NOT_RUNNING};
use crate::state::{notify, Shared};

/// A game running by hand, as the window shows it.
#[derive(Debug, Clone, Serialize)]
pub struct Playing {
    pub appid: u32,
    /// Unix time it started.
    pub since: u64,
}

/// Steam lets an account run at most 32 games at once.
const MAX_GAMES: usize = 30;
/// How long a started copy gets to connect to Steam before its failure counts.
const START_CHECK: Duration = Duration::from_secs(3);

static GAMES: Mutex<Vec<(u32, Child)>> = Mutex::new(Vec::new());

/// Start the game. Off the window's thread: it waits a few seconds to see that Steam took it.
pub fn start(app: &AppHandle, appid: u32) -> Result<(), Msg> {
    if process::steam_dir().is_none() {
        return Err(msg("err.steam_missing"));
    }
    if GAMES.lock().unwrap().iter().any(|(a, _)| *a == appid) {
        return Ok(());
    }
    if GAMES.lock().unwrap().len() >= MAX_GAMES {
        return Err(msg("err.play_limit"));
    }
    let mut c = process::spawn(appid).map_err(|e| {
        log::warn!("could not start {appid}: {e}");
        msg("err.play_failed")
    })?;
    std::thread::sleep(START_CHECK);
    if let Ok(Some(status)) = c.try_wait() {
        return Err(match status.code() {
            Some(EXIT_NO_STEAM) => msg("err.steam_missing"),
            Some(EXIT_NOT_RUNNING) => msg("err.steam_not_running"),
            code => {
                log::warn!("game {appid} ended at once (exit {code:?})");
                msg("err.play_failed")
            }
        });
    }
    let first = {
        let mut games = GAMES.lock().unwrap();
        games.push((appid, c));
        games.len() == 1
    };
    log::info!("game {appid} started by hand");
    app.state::<Shared>().lock().unwrap().playing.push(Playing { appid, since: now() });
    notify(app);
    if first {
        let app = app.clone();
        std::thread::spawn(move || watch(&app));
    }
    Ok(())
}

/// Stop the game the way a game quits (it lets Steam go).
pub fn stop(app: &AppHandle, appid: u32) {
    let child = {
        let mut games = GAMES.lock().unwrap();
        games.iter().position(|(a, _)| *a == appid).map(|i| games.remove(i).1)
    };
    forget(app, appid);
    if let Some(c) = child {
        end(c, Duration::from_secs(5));
        log::info!("game {appid} stopped by hand");
    }
}

/// Stop every game started by hand, one after another, like closing them one by one.
pub fn stop_all(app: &AppHandle) {
    let appids: Vec<u32> = GAMES.lock().unwrap().iter().map(|(a, _)| *a).collect();
    for appid in appids {
        stop(app, appid);
    }
}

/// The program is quitting: all of them at once.
pub fn stop_now() {
    let mut children: Vec<Child> = GAMES.lock().unwrap().drain(..).map(|(_, c)| c).collect();
    for c in &mut children {
        drop(c.stdin.take());
    }
    for c in children {
        end(c, Duration::from_secs(2));
    }
}

fn forget(app: &AppHandle, appid: u32) {
    app.state::<Shared>().lock().unwrap().playing.retain(|p| p.appid != appid);
    notify(app);
}

/// While games run: a copy that ended by itself (Steam closed or signed out) is taken off the list.
fn watch(app: &AppHandle) {
    loop {
        std::thread::sleep(Duration::from_secs(5));
        let ended: Vec<u32> = {
            let mut games = GAMES.lock().unwrap();
            let mut ended = Vec::new();
            games.retain_mut(|(a, c)| {
                let alive = matches!(c.try_wait(), Ok(None));
                if !alive {
                    ended.push(*a);
                }
                alive
            });
            if games.is_empty() && ended.is_empty() {
                return;
            }
            ended
        };
        for appid in ended {
            log::info!("game {appid} ended by itself");
            forget(app, appid);
        }
    }
}
