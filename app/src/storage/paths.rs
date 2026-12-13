//! SHARED BACKEND LAYER - the same, byte for byte, in every app of the family (see SHARED.md);
//! what differs between the apps is read from identity.rs.
//!
//! Everything lives in `%APPDATA%\<App>`, folders only: `data\`, `logs\`, `webview\`, `update\` and the app's own
//! folders (backups, sessions, a cache). Nothing next to the exe, in %LOCALAPPDATA% or %TEMP%.
//! No migrations: the app knows no older layout; copies installed before a change are moved outside the app.

use std::path::PathBuf;

use serde::{Deserialize, Serialize};

/// `%APPDATA%\<App>`: folders only. An app's own folder (`backups`, `sessions`...) is `app_dir().join(...)`.
pub fn app_dir() -> PathBuf {
    std::env::var_os("APPDATA").map(PathBuf::from).unwrap_or_else(|| PathBuf::from(".")).join(crate::identity::NAME)
}

pub fn data_dir() -> PathBuf {
    app_dir().join("data")
}

pub fn log_dir() -> PathBuf {
    app_dir().join("logs")
}

pub fn update_dir() -> PathBuf {
    app_dir().join("update")
}

/// WebView2 data: in the app's folder, not in %LOCALAPPDATA%.
pub fn webview_dir() -> PathBuf {
    app_dir().join("webview")
}

/// A file that can't be read as JSON is kept as `<name>.bad` rather than silently replaced by the next save.
pub fn read_json<T: for<'de> Deserialize<'de> + Default>(name: &str) -> T {
    let path = data_dir().join(name);
    let Ok(text) = std::fs::read_to_string(&path) else { return T::default() };
    serde_json::from_str(&text).unwrap_or_else(|_| {
        let _ = std::fs::rename(&path, path.with_extension("bad"));
        T::default()
    })
}

/// Written to `<name>.tmp` first and then moved over: a crash mid-write never leaves half a file.
pub fn write_json<T: Serialize>(name: &str, value: &T) -> Result<(), String> {
    std::fs::create_dir_all(data_dir()).map_err(|e| e.to_string())?;
    let path = data_dir().join(name);
    let tmp = path.with_extension("tmp");
    std::fs::write(&tmp, serde_json::to_string_pretty(value).unwrap()).map_err(|e| e.to_string())?;
    std::fs::rename(tmp, path).map_err(|e| e.to_string())
}

/// The main window's normal place between runs (outer rectangle in pixels) and whether it was maximized.
#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq)]
pub struct WindowGeometry {
    pub x: i32,
    pub y: i32,
    pub width: u32,
    pub height: u32,
    pub maximized: bool,
}

pub fn load_window() -> Option<WindowGeometry> {
    read_json("window.json")
}

pub fn save_window(g: &WindowGeometry) -> Result<(), String> {
    write_json("window.json", g)
}

#[cfg(test)]
mod tests {
    #[test]
    fn everything_is_in_one_folder_of_folders() {
        let root = super::app_dir();
        assert!(root.ends_with(crate::identity::NAME));
        for dir in [super::data_dir(), super::log_dir(), super::update_dir(), super::webview_dir()] {
            assert_eq!(dir.parent(), Some(root.as_path()));
        }
    }

    /// As on a clean computer: whatever the app writes, the root of its folder holds folders only.
    #[test]
    fn the_root_holds_folders_only() {
        let tmp = std::env::temp_dir().join(format!("app-paths-test-{}", std::process::id()));
        std::env::set_var("APPDATA", &tmp);
        super::write_json("probe.json", &1).unwrap();
        super::save_window(&super::WindowGeometry { x: 0, y: 0, width: 960, height: 600, maximized: false }).unwrap();
        for dir in [super::log_dir(), super::update_dir(), super::webview_dir()] {
            std::fs::create_dir_all(dir).unwrap();
        }
        let files: Vec<_> = std::fs::read_dir(super::app_dir()).unwrap().flatten()
            .filter(|e| !e.path().is_dir()).map(|e| e.file_name()).collect();
        let _ = std::fs::remove_dir_all(&tmp);
        assert!(files.is_empty(), "files at the root: {files:?}");
    }
}
