//! The program itself: its state for the window, its settings, links, the tray menu's "Open" and "Quit".

use std::sync::atomic::{AtomicBool, Ordering};

use serde_json::{json, Value};
use tauri::{AppHandle, Emitter, State};

use crate::error::{msg, raw, storage, Msg};
use crate::models::AccountView;
use crate::platform::system::{open_url as shell_open, since_start_ms};
use crate::platform::{tray, window};
use crate::services::{idle, jobs, play};
use crate::state::{notify, Shared};
use crate::storage::store::{self, Settings};
use crate::VERSION;

#[tauri::command]
pub fn get_state(state: State<Shared>) -> Value {
    // The window's first read: slow starts show in the log which step took the time.
    static FIRST: AtomicBool = AtomicBool::new(true);
    if FIRST.swap(false, Ordering::Relaxed) {
        log::info!("window reads its data: {} ms after process start", since_start_ms());
    }
    let s = state.lock().unwrap();
    let account = s.account.as_ref().map(|a| AccountView {
        steamid: a.steamid.clone(),
        name: a.name.clone(),
        avatar: a.avatar.clone(),
        expires: s.token.as_ref().filter(|t| !t.expires_within(30)).map_or(0, |t| t.expires),
    });
    json!({
        "version": VERSION,
        "settings": s.settings,
        "account": account,
        "signing_in": s.signing_in,
        "job": s.job,
        "idle": s.idle,
        "playing": s.playing,
        // Check once at startup if enabled. Skip after an update and in debug builds, where the release
        // would replace the local build.
        "update_on_start": !s.after_update && !cfg!(debug_assertions),
    })
}

#[tauri::command]
pub fn save_settings(mut settings: Settings, state: State<Shared>, app: AppHandle) -> Result<(), Msg> {
    if settings.language != "en" {
        settings.language = "ru".into();
    }
    // Held through the write: saves follow one another, the last one stays on disk and in memory.
    let mut s = state.lock().unwrap();
    store::save_settings(&settings).map_err(storage)?;
    s.settings = settings;
    drop(s);
    notify(&app);
    Ok(())
}

/// In the default browser; only Steam's own sites.
#[tauri::command]
pub fn open_url(url: String) -> Result<(), Msg> {
    const ALLOWED: [&str; 2] = ["https://steamcommunity.com/", "https://store.steampowered.com/"];
    if !ALLOWED.iter().any(|p| url.starts_with(p)) {
        return Err(msg("err.bad_request"));
    }
    shell_open(&url).map_err(raw)
}

#[tauri::command]
pub fn open_window(app: AppHandle) {
    tray::show_main(&app);
}

/// While an operation changes the account the main window gets "quit-requested" and asks first (`force` - it did).
#[tauri::command]
pub fn quit(force: bool, app: AppHandle) {
    quit_app(&app, force);
}

pub fn quit_app(app: &AppHandle, force: bool) {
    if !force && jobs::running(app) {
        tray::show_main(app);
        let _ = app.emit("quit-requested", ());
        return;
    }
    idle::stop_now();
    play::stop_now();
    window::save_main(app);
    app.exit(0);
}
