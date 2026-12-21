//! The head of the support report; the shared report puts the log after it.

use tauri::{AppHandle, Manager};

use crate::platform::system::windows_version;
use crate::state::{AppState, Shared};
use crate::VERSION;

/// The lock is released before the log is read.
pub fn text(app: &AppHandle) -> String {
    let facts = Facts::read();
    summary(&app.state::<Shared>().lock().unwrap(), &facts)
}

/// Read before the state is locked: nothing slow runs under the lock.
pub struct Facts {
    windows: String,
}

impl Facts {
    pub fn read() -> Self {
        Facts { windows: windows_version() }
    }
}

pub fn summary(s: &AppState, f: &Facts) -> String {
    let mut out = format!("SteamCenter {VERSION}\nWindows: {}\n\nAccount: ", f.windows);
    match (&s.account, &s.token) {
        (Some(a), Some(t)) => out.push_str(&format!("{} ({}), signed in until {} (unix), expired: {}\n", a.name, a.steamid, t.expires, t.expires_within(0))),
        (Some(a), None) => out.push_str(&format!("{} ({}), sign-in lost\n", a.name, a.steamid)),
        _ => out.push_str("not signed in\n"),
    }
    out.push_str(&format!("\nSettings: {}\n\nLog:\n", serde_json::to_string(&s.settings).unwrap_or_default()));
    out
}
