//! The app's own data: the account, settings and the window's place in `data\`, backups of the private-games list in
//! `backups\`. The access token is stored only encrypted with DPAPI (bound to the Windows user).

use std::collections::BTreeSet;
use std::path::PathBuf;

use serde::{Deserialize, Serialize};
pub use super::paths::{app_dir, data_dir, update_dir, webview_dir};
pub use super::sealed::Sealed;

fn backup_dir() -> PathBuf {
    app_dir().join("backups")
}

/// The signed-in Steam account: its name and avatar are kept for the window, the token - sealed.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Account {
    pub steamid: String,
    pub name: String,
    pub avatar: String,
    pub token: Sealed,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq)]
#[serde(default)]
pub struct Settings {
    #[serde(deserialize_with = "crate::platform::ui_language::deserialize")]
    pub language: String,
    pub close_to_tray: bool,
    /// On by default: people forget to update.
    pub auto_update: bool,
    /// Card idling leaves out games with Valve Anti-Cheat. On by default, to be safe.
    pub skip_vac: bool,
}

impl Default for Settings {
    fn default() -> Self {
        Self { language: crate::platform::ui_language::system_default().into(), close_to_tray: false, auto_update: true, skip_vac: true }
    }
}

/// A file that can't be read as JSON is kept as `<name>.bad` rather than silently replaced by the next save.
fn read_json<T: for<'de> Deserialize<'de> + Default>(path: PathBuf) -> T {
    let Ok(text) = std::fs::read_to_string(&path) else { return T::default() };
    serde_json::from_str(&text).unwrap_or_else(|_| {
        let _ = std::fs::rename(&path, path.with_extension("bad"));
        T::default()
    })
}

fn write_json<T: Serialize>(path: PathBuf, value: &T) -> Result<(), String> {
    if let Some(dir) = path.parent() {
        std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
    }
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_string_pretty(value).unwrap()).map_err(|e| e.to_string())?;
    std::fs::rename(tmp, path).map_err(|e| e.to_string())
}

pub fn load_account() -> Option<Account> {
    read_json(data_dir().join("account.json"))
}

pub fn save_account(a: Option<&Account>) -> Result<(), String> {
    let path = data_dir().join("account.json");
    match a {
        Some(a) => write_json(path, a),
        None => match std::fs::remove_file(path) {
            Err(e) if e.kind() != std::io::ErrorKind::NotFound => Err(e.to_string()),
            _ => Ok(()),
        },
    }
}

pub fn load_settings() -> Settings {
    read_json(data_dir().join("settings.json"))
}

pub fn save_settings(s: &Settings) -> Result<(), String> {
    write_json(data_dir().join("settings.json"), s)
}

/// The private-games list as it was before a change: made before every change, to undo it.
#[derive(Debug, Default, Serialize, Deserialize)]
#[serde(default)]
struct Backup {
    steamid: String,
    created: i64,
    appids: BTreeSet<u32>,
}

#[derive(Debug, Serialize)]
pub struct BackupInfo {
    pub name: String,
    pub created: i64,
    pub count: usize,
}

/// How many backups are kept (the oldest go first).
const KEEP_BACKUPS: usize = 30;

pub fn save_backup(steamid: &str, appids: &BTreeSet<u32>) -> Result<(), String> {
    let now = chrono::Local::now();
    let name = format!("private-{}.json", now.format("%Y-%m-%d_%H-%M-%S"));
    write_json(backup_dir().join(name), &Backup { steamid: steamid.into(), created: now.timestamp(), appids: appids.clone() })?;
    let mut names = backup_names();
    names.sort();
    for old in names.iter().take(names.len().saturating_sub(KEEP_BACKUPS)) {
        let _ = std::fs::remove_file(backup_dir().join(old));
    }
    Ok(())
}

fn backup_names() -> Vec<String> {
    let Ok(dir) = std::fs::read_dir(backup_dir()) else { return Vec::new() };
    dir.filter_map(|e| e.ok()?.file_name().into_string().ok()).filter(|n| valid_backup_name(n)).collect()
}

/// Only our own file names: the window sends a name back, and it must not lead out of the folder.
fn valid_backup_name(name: &str) -> bool {
    name.starts_with("private-") && name.ends_with(".json") && name.bytes().all(|b| b.is_ascii_alphanumeric() || b"-_.".contains(&b)) && !name.contains("..")
}

/// The backups of this account, newest first.
pub fn list_backups(steamid: &str) -> Vec<BackupInfo> {
    let mut list: Vec<BackupInfo> = backup_names()
        .into_iter()
        .filter_map(|name| {
            let b: Backup = serde_json::from_str(&std::fs::read_to_string(backup_dir().join(&name)).ok()?).ok()?;
            (b.steamid == steamid).then_some(BackupInfo { name, created: b.created, count: b.appids.len() })
        })
        .collect();
    list.sort_by(|a, b| b.name.cmp(&a.name));
    list
}

pub fn load_backup(steamid: &str, name: &str) -> Option<BTreeSet<u32>> {
    if !valid_backup_name(name) {
        return None;
    }
    let b: Backup = serde_json::from_str(&std::fs::read_to_string(backup_dir().join(name)).ok()?).ok()?;
    (b.steamid == steamid).then_some(b.appids)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_defaults_fill_missing_fields() {
        let s: Settings = serde_json::from_str(r#"{"language":"en"}"#).unwrap();
        assert_eq!(s.language, "en");
        assert!(s.auto_update);
        assert!(s.skip_vac);
        assert!(!s.close_to_tray);
    }

    #[test]
    fn backup_names_cannot_leave_the_folder() {
        assert!(valid_backup_name("private-2026-11-16_10-00-00.json"));
        assert!(!valid_backup_name("private-..\\..\\account.json"));
        assert!(!valid_backup_name("private-../x.json"));
        assert!(!valid_backup_name("account.json"));
    }
}

#[test]
fn system_default_and_saved_choice() {
    let system = crate::platform::ui_language::system_default();
    assert_eq!(Settings::default().language, system);
    for (json, expected) in [
        ("{}", system),
        (r#"{"language":"invalid"}"#, system),
        (r#"{"language":null}"#, system),
        (r#"{"language":"ru"}"#, "ru"),
        (r#"{"language":"en"}"#, "en"),
    ] {
        assert_eq!(serde_json::from_str::<Settings>(json).unwrap().language, expected);
    }
}
