//! Achievements of a game: what the account has (from the Steam client, platform/stats.rs) with their names,
//! descriptions and pictures (from the schema the client keeps), and unlocking or locking them.
//!
//! Every change is checked here before a copy of the program is started: the achievements must be in the game's
//! schema (so whether one is protected is known) and none may be protected. Without the schema nothing is changed.

use std::collections::{HashMap, HashSet};
use std::sync::Mutex;

use serde::Serialize;
use steamcenter_steam::{achievement_defs, achievement_icon_url, parse_kv, steam_language, AchievementDef};
use tauri::{AppHandle, Manager};

use crate::error::{msg, msg_param, Msg};
use crate::platform::idle::steam_dir;
use crate::platform::stats::{self, Request, State};
use crate::state::Shared;

/// One request to Steam at a time.
static BUSY: Mutex<()> = Mutex::new(());

#[derive(Debug, Clone, Serialize)]
pub struct AchievementView {
    pub id: String,
    pub name: String,
    pub description: String,
    /// The picture for its state (coloured when unlocked).
    pub icon: String,
    pub achieved: bool,
    /// Unix time; 0 - not unlocked or unknown.
    pub unlock_time: u64,
    pub hidden: bool,
    /// Only the game's servers may set it: not changed here.
    pub protected: bool,
}

#[derive(Debug, Clone, Serialize)]
pub struct AchievementsView {
    pub appid: u32,
    pub achievements: Vec<AchievementView>,
    /// The schema was read: names, pictures and protection are known (changes need it).
    pub schema: bool,
}

/// The account's achievements of the game.
pub fn load(app: &AppHandle, appid: u32) -> Result<AchievementsView, Msg> {
    let (steamid, language) = account(app)?;
    let _busy = BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let states = stats::run(appid, &steamid, &Request::default())?;
    Ok(view(appid, states, schema(appid, &language).ok()))
}

/// Unlock and lock achievements, then show them as Steam now has them.
pub fn change(app: &AppHandle, appid: u32, unlock: Vec<String>, lock: Vec<String>) -> Result<AchievementsView, Msg> {
    let (steamid, language) = account(app)?;
    if unlock.is_empty() && lock.is_empty() {
        return load(app, appid);
    }
    let defs = schema(appid, &language).map_err(|e| {
        log::warn!("achievements of {appid} not changed: no schema ({e})");
        msg("err.stats_schema")
    })?;
    check(&defs, &unlock, &lock)?;
    let _busy = BUSY.lock().unwrap_or_else(|e| e.into_inner());
    let states = stats::run(appid, &steamid, &Request { unlock: unlock.clone(), lock: lock.clone() })?;
    // Steam's own answer after storing: what really changed.
    let achieved: HashMap<&str, bool> = states.iter().map(|s| (s.id.as_str(), s.achieved)).collect();
    let done = |ids: &[String], want: bool| ids.iter().filter(|id| achieved.get(id.as_str()) == Some(&want)).count();
    log::info!("achievements of {appid}: {} of {} unlocked, {} of {} locked", done(&unlock, true), unlock.len(), done(&lock, false), lock.len());
    Ok(view(appid, states, Some(defs)))
}

/// Every achievement named is in the schema, none is protected, none is asked both ways.
fn check(defs: &[AchievementDef], unlock: &[String], lock: &[String]) -> Result<(), Msg> {
    let both: HashSet<&String> = unlock.iter().collect::<HashSet<_>>().intersection(&lock.iter().collect()).copied().collect();
    if let Some(id) = both.into_iter().next() {
        return Err(msg_param("err.stats_unknown", "name", id));
    }
    let by_id: HashMap<&str, &AchievementDef> = defs.iter().map(|d| (d.id.as_str(), d)).collect();
    for id in unlock.iter().chain(lock) {
        let def = by_id.get(id.as_str()).ok_or_else(|| msg_param("err.stats_unknown", "name", id))?;
        if def.protected {
            return Err(msg_param("err.stats_protected", "name", &def.name));
        }
    }
    Ok(())
}

fn account(app: &AppHandle) -> Result<(String, String), Msg> {
    let state = app.state::<Shared>();
    let s = state.lock().unwrap();
    let account = s.account.as_ref().ok_or_else(|| msg("err.signed_out"))?;
    Ok((account.steamid.clone(), steam_language(&s.settings.language).to_string()))
}

/// The game's achievements from the schema the Steam client keeps (it writes it when the game's stats are asked for).
fn schema(appid: u32, language: &str) -> Result<Vec<AchievementDef>, String> {
    let path = steam_dir().ok_or("no Steam")?.join("appcache").join("stats").join(format!("UserGameStatsSchema_{appid}.bin"));
    let data = std::fs::read(&path).map_err(|e| format!("{}: {e}", path.display()))?;
    achievement_defs(&parse_kv(&data)?, appid, language)
}

/// The states in the schema's order, with its names; achievements only one of them knows are kept too.
fn view(appid: u32, states: Vec<State>, defs: Option<Vec<AchievementDef>>) -> AchievementsView {
    let schema = defs.is_some();
    let defs = defs.unwrap_or_default();
    let mut list: Vec<AchievementView> = Vec::with_capacity(states.len().max(defs.len()));
    let by_id: HashMap<&str, &State> = states.iter().map(|s| (s.id.as_str(), s)).collect();
    let known: HashSet<&str> = defs.iter().map(|d| d.id.as_str()).collect();
    for d in &defs {
        let state = by_id.get(d.id.as_str());
        let achieved = state.is_some_and(|s| s.achieved);
        let icon = if achieved || d.icon_gray.is_empty() { &d.icon } else { &d.icon_gray };
        list.push(AchievementView {
            id: d.id.clone(),
            name: d.name.clone(),
            description: d.description.clone(),
            icon: achievement_icon_url(appid, icon),
            achieved,
            unlock_time: state.map_or(0, |s| s.unlock_time),
            hidden: d.hidden,
            // In the schema but not in what the client lists for the account: the copy would refuse to change it.
            protected: d.protected || (!states.is_empty() && state.is_none()),
        });
    }
    for s in states.iter().filter(|s| !known.contains(s.id.as_str())) {
        list.push(AchievementView {
            name: s.id.clone(),
            id: s.id.clone(),
            description: String::new(),
            icon: String::new(),
            achieved: s.achieved,
            unlock_time: s.unlock_time,
            hidden: false,
            // Not in the schema: whether it is protected is unknown, so it is treated as such.
            protected: true,
        });
    }
    AchievementsView { appid, achievements: list, schema }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn def(id: &str, protected: bool) -> AchievementDef {
        AchievementDef {
            id: id.into(),
            name: id.to_lowercase(),
            description: String::new(),
            icon: "c.jpg".into(),
            icon_gray: "g.jpg".into(),
            hidden: false,
            protected,
        }
    }

    #[test]
    fn changes_are_checked() {
        let defs = [def("A", false), def("B", true)];
        let s = |v: &[&str]| v.iter().map(|x| x.to_string()).collect::<Vec<_>>();
        assert!(check(&defs, &s(&["A"]), &[]).is_ok());
        assert_eq!(check(&defs, &s(&["B"]), &[]).unwrap_err().code, "err.stats_protected");
        assert_eq!(check(&defs, &[], &s(&["C"])).unwrap_err().code, "err.stats_unknown");
        assert_eq!(check(&defs, &s(&["A"]), &s(&["A"])).unwrap_err().code, "err.stats_unknown");
    }

    #[test]
    fn view_joins_states_and_schema() {
        let states = vec![
            State { id: "A".into(), achieved: true, unlock_time: 5 },
            State { id: "X".into(), achieved: false, unlock_time: 0 },
        ];
        let v = view(10, states, Some(vec![def("A", false), def("B", false)]));
        let ids: Vec<&str> = v.achievements.iter().map(|a| a.id.as_str()).collect();
        assert_eq!(ids, ["A", "B", "X"]);
        assert!(v.achievements[0].icon.ends_with("/10/c.jpg") && v.achievements[0].achieved);
        assert!(v.achievements[1].icon.ends_with("/10/g.jpg") && !v.achievements[1].achieved);
        assert!(v.achievements[1].protected, "not listed by the client: not changed");
        assert!(v.achievements[2].protected);
        assert!(!view(10, vec![], None).schema);
    }
}
