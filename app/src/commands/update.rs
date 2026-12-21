//! SHARED BACKEND LAYER - the same, byte for byte, in every app of the family (see SHARED.md);
//! what differs between the apps is read from identity.rs.
//!
//! The button in Settings and the check at startup are the same two commands. The app defines which operations block a restart in identity.rs.

use std::sync::atomic::{AtomicBool, Ordering};

use app_update::UpdateError;
use tauri::AppHandle;

use crate::error::{msg, msg_detail, msg_with, raw, Msg};
use crate::identity;
use crate::platform::window;
use crate::storage::paths;

/// Command-line flag of the restart after an update: `--after-update <pid of the previous process>`.
pub const AFTER_UPDATE: &str = "--after-update";

/// One download at a time (the button pressed again while the startup check downloads).
static UPDATING: AtomicBool = AtomicBool::new(false);

/// None when this version is the latest.
#[tauri::command(async)]
pub fn check_update() -> Result<Option<String>, Msg> {
    if identity::RELEASES.repo.trim().is_empty() {
        return Ok(None);
    }
    let r = identity::RELEASES.latest().map_err(update_error)?;
    Ok((r.version > app_update::Version::current()).then(|| r.version.to_string()))
}

/// Not while the app does work a restart would cut off.
#[tauri::command(async)]
pub fn install_update(app: AppHandle) -> Result<(), Msg> {
    if let Some(busy) = identity::update_blocked(&app) {
        return Err(busy);
    }
    if UPDATING.swap(true, Ordering::SeqCst) {
        return Err(msg("err.update_running"));
    }
    let r = identity::RELEASES.latest().map_err(update_error).and_then(|release| download_update(&app, release));
    if r.is_err() {
        UPDATING.store(false, Ordering::SeqCst);
    }
    r
}

/// The full reason goes to the log.
fn update_error(e: UpdateError) -> Msg {
    log::warn!("update failed: {e}");
    let detail = match e {
        UpdateError::NoRelease => msg("detail.no_release"),
        UpdateError::Unreachable(_) => msg("detail.github_unreachable"),
        UpdateError::BadRelease(_) => msg("detail.bad_release"),
        UpdateError::Download(_) => msg("detail.download"),
        UpdateError::File(e) => raw(e),
    };
    msg_with("err.update", detail)
}

fn download_update(app: &AppHandle, r: app_update::Release) -> Result<(), Msg> {
    let dir = paths::update_dir();
    let new = dir.join(format!("{}.new", identity::RELEASES.asset));
    r.download_to(identity::RELEASES.asset, &new).map_err(|e| {
        let _ = std::fs::remove_file(&new);
        update_error(e)
    })?;
    // Work started while it was downloading: the restart would cut it off - next time, then.
    if let Some(busy) = identity::update_blocked(app) {
        let _ = std::fs::remove_file(&new);
        log::info!("update to {} postponed: {}", r.version, busy.code);
        return Err(busy);
    }
    let exe = app_update::replace_running_exe(&new, &dir).map_err(|e| {
        let _ = std::fs::remove_file(&new);
        update_error(e)
    })?;
    log::info!("updating to {}: restarting", r.version);
    identity::before_restart(app);
    // The new process waits for this one to exit: otherwise it would see a running copy and quit.
    std::process::Command::new(&exe)
        .args([AFTER_UPDATE, &std::process::id().to_string()])
        .args(identity::restart_args())
        .spawn()
        .map_err(|e| msg_detail("err.update", e))?;
    window::save_main(app);
    app.exit(0);
    Ok(())
}
