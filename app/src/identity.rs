//! What the shared backend layer reads from this app (see SHARED.md).

use tauri::{AppHandle, Manager};

use crate::error::{msg, Msg};
use crate::state::Shared;

/// The app's folder in %APPDATA%, the window and tray titles, the Run value of "Start with Windows".
pub const NAME: &str = "SteamCenter";

/// Installed copies check this repository: it never changes.
pub static RELEASES: app_update::Releases = app_update::Releases {
    repo: "144bytes/SteamCenter",
    asset: "SteamCenter.exe",
    user_agent: concat!("SteamCenter/", env!("CARGO_PKG_VERSION")),
    max_download: app_update::MAX_DOWNLOAD,
};

/// The main window's first size (the family's minimum, 960x600, is in window.rs).
pub const WINDOW_SIZE: (f64, f64) = (1080.0, 720.0);

/// Work an update's restart must not cut off, as the message the window shows. Asked before the download and again
/// after it. Here: an operation that changes the account (the restart would cut it halfway).
pub fn update_blocked(app: &AppHandle) -> Option<Msg> {
    crate::services::jobs::running(app).then(|| msg("err.update_busy"))
}

/// Right before an update's restart: save what must not be lost.
pub fn before_restart(_app: &AppHandle) {}

/// What the new copy is started with besides `--after-update <pid>`.
pub fn restart_args() -> Vec<String> {
    Vec::new()
}

/// Right before the main window hides to the tray.
pub fn before_hide(_app: &AppHandle) {}

pub fn close_to_tray(app: &AppHandle) -> bool {
    app.state::<Shared>().lock().unwrap().settings.close_to_tray
}

/// Closing the window when it doesn't go to the tray.
pub fn quit(app: &AppHandle) {
    crate::commands::app::quit_app(app, false);
}
