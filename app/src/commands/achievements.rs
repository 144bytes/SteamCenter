//! Achievements of a game: read them, unlock or lock them (through the running Steam client).

use std::collections::HashMap;
use std::sync::Mutex;

use tauri::{AppHandle, State};

use crate::commands::library::library;
use crate::error::Msg;
use crate::models::GameView;
use crate::services::account::client;
use crate::services::achievements::{self, AchievementsView};
use crate::state::Shared;

/// How many achievements each game has, asked once per run of the program: it hardly ever changes.
static COUNTS: Mutex<Option<HashMap<u32, u32>>> = Mutex::new(None);

/// The games that have achievements, with their count. If Steam can't say, the games with community stats.
#[tauri::command(async)]
pub fn get_achievement_games(state: State<Shared>) -> Result<Vec<GameView>, Msg> {
    let c = client(&state)?;
    let mut games: Vec<GameView> = library(&c)?.into_iter().filter(|g| g.stats).collect();
    let unknown: Vec<u32> = {
        let counts = COUNTS.lock().unwrap();
        games.iter().map(|g| g.appid).filter(|a| counts.as_ref().is_none_or(|m| !m.contains_key(a))).collect()
    };
    if !unknown.is_empty() {
        match c.achievement_counts(&unknown) {
            Ok(found) => {
                let mut counts = COUNTS.lock().unwrap();
                let counts = counts.get_or_insert_with(HashMap::new);
                // A game left out of the answer has none.
                counts.extend(unknown.iter().map(|a| (*a, found.get(a).copied().unwrap_or(0))));
            }
            Err(e) => {
                log::warn!("no achievement counts: {e}");
                return Ok(games);
            }
        }
    }
    let counts = COUNTS.lock().unwrap();
    let counts = counts.as_ref().expect("filled above");
    games.retain_mut(|g| {
        g.achievements = counts.get(&g.appid).copied();
        g.achievements.unwrap_or(0) > 0
    });
    Ok(games)
}

#[tauri::command(async)]
pub fn get_achievements(appid: u32, app: AppHandle) -> Result<AchievementsView, Msg> {
    achievements::load(&app, appid)
}

#[tauri::command(async)]
pub fn set_achievements(appid: u32, unlock: Vec<String>, lock: Vec<String>, app: AppHandle) -> Result<AchievementsView, Msg> {
    achievements::change(&app, appid, unlock, lock)
}
