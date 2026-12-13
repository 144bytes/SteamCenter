//! The game library and its privacy: games marked private are hidden from everyone but the owner (as if not owned).
//! Every change first saves the current private list, so it can be put back.

use std::collections::{BTreeSet, HashSet};

use steamcenter_steam::{icon_url, Client};
use tauri::{AppHandle, State};

use crate::error::{msg, steam, storage, Msg};
use crate::models::GameView;
use crate::services::account::client;
use crate::services::{jobs, play};
use crate::state::{notify, Shared};
use crate::storage::store::{self, BackupInfo};

#[tauri::command(async)]
pub fn get_library(state: State<Shared>) -> Result<Vec<GameView>, Msg> {
    library(&client(&state)?)
}

/// The owned games, the private ones marked.
pub(crate) fn library(c: &Client) -> Result<Vec<GameView>, Msg> {
    let private = c.private_apps().map_err(steam)?;
    let mut games: Vec<GameView> = c
        .owned_games()
        .map_err(steam)?
        .into_iter()
        .map(|g| GameView {
            private: private.contains(&g.appid),
            game: !g.name.is_empty(),
            icon: icon_url(g.appid, &g.icon),
            name: if g.name.is_empty() { format!("App {}", g.appid) } else { g.name },
            appid: g.appid,
            playtime: g.playtime,
            last_played: g.last_played,
            stats: g.stats,
            achievements: None,
        })
        .collect();
    // Private apps the library list leaves out (games and their DLC): named by the store, which also says which
    // of them are games.
    let listed: HashSet<u32> = games.iter().map(|g| g.appid).collect();
    let missing: Vec<u32> = private.iter().copied().filter(|id| !listed.contains(id)).collect();
    if !missing.is_empty() {
        let items = c.store_items(&missing).unwrap_or_else(|e| {
            log::warn!("no store names for {} private apps: {e}", missing.len());
            Default::default()
        });
        games.extend(missing.into_iter().map(|appid| {
            let item = items.get(&appid).filter(|i| !i.name.is_empty());
            GameView {
                game: item.is_some_and(|i| i.game),
                name: item.map_or_else(|| format!("App {appid}"), |i| i.name.clone()),
                appid,
                icon: String::new(),
                playtime: 0,
                last_played: 0,
                // Private games outside the library list: not known, the Achievements page tries them anyway.
                stats: true,
                private: true,
                achievements: None,
            }
        }));
    }
    games.sort_by_cached_key(|g| g.name.to_lowercase());
    Ok(games)
}

/// Mark the games private (`private`) or not. Only the ones whose mark changes are sent; returns their count.
#[tauri::command(async)]
pub fn set_private(appids: Vec<u32>, private: bool, app: AppHandle, state: State<Shared>) -> Result<usize, Msg> {
    let c = client(&state)?;
    let job = jobs::start(&app, "library")?;
    let current = c.private_apps().map_err(steam)?;
    let todo: Vec<u32> = appids.into_iter().filter(|id| current.contains(id) != private).collect::<BTreeSet<_>>().into_iter().collect();
    if todo.is_empty() {
        return Ok(0);
    }
    store::save_backup(c.steamid(), &current).map_err(storage)?;
    c.set_private(&todo, private, |done, total| job.progress(done, total)).map_err(steam)?;
    log::info!("{} games marked {}", todo.len(), if private { "private" } else { "public" });
    // The Cards page marks private games: it shows the change at once.
    let mut s = state.lock().unwrap();
    for g in s.idle.games.iter_mut().filter(|g| todo.contains(&g.appid)) {
        g.private = private;
    }
    drop(s);
    notify(&app);
    Ok(todo.len())
}

/// Which of the games the store gives for free (asked when the library shows only those).
#[tauri::command(async)]
pub fn get_free_games(appids: Vec<u32>, state: State<Shared>) -> Result<Vec<u32>, Msg> {
    let items = client(&state)?.store_items(&appids).map_err(steam)?;
    Ok(items.into_iter().filter(|(_, i)| i.free).map(|(id, _)| id).collect())
}

#[tauri::command]
pub fn list_backups(state: State<Shared>) -> Vec<BackupInfo> {
    let s = state.lock().unwrap();
    s.account.as_ref().map(|a| store::list_backups(&a.steamid)).unwrap_or_default()
}

/// Make the private list exactly what the backup holds; returns how many games changed.
#[tauri::command(async)]
pub fn restore_backup(name: String, app: AppHandle, state: State<Shared>) -> Result<usize, Msg> {
    let c = client(&state)?;
    let wanted = store::load_backup(c.steamid(), &name).ok_or_else(|| msg("err.backup_missing"))?;
    let job = jobs::start(&app, "library")?;
    let current = c.private_apps().map_err(steam)?;
    let hide: Vec<u32> = wanted.difference(&current).copied().collect();
    let show: Vec<u32> = current.difference(&wanted).copied().collect();
    let total = hide.len() + show.len();
    if total == 0 {
        return Ok(0);
    }
    store::save_backup(c.steamid(), &current).map_err(storage)?;
    c.set_private(&hide, true, |done, _| job.progress(done, total)).map_err(steam)?;
    c.set_private(&show, false, |done, _| job.progress(hide.len() + done, total)).map_err(steam)?;
    log::info!("private list restored from {name}: {} hidden, {} shown", hide.len(), show.len());
    Ok(total)
}

/// Run a game by hand (from the library), until stopped.
#[tauri::command(async)]
pub fn play_start(appid: u32, app: AppHandle) -> Result<(), Msg> {
    play::start(&app, appid)
}

#[tauri::command(async)]
pub fn play_stop(appid: u32, app: AppHandle) {
    play::stop(&app, appid);
}

#[tauri::command(async)]
pub fn play_stop_all(app: AppHandle) {
    play::stop_all(&app);
}
