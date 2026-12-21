//! SHARED BACKEND LAYER - the same, byte for byte, in every app of the family (see SHARED.md);
//! what differs between the apps is read from identity.rs.

use tauri::AppHandle;

use crate::error::{storage, Msg};
use crate::services::{report, summary};
use crate::storage::logs;

#[tauri::command]
pub fn get_logs() -> Vec<logs::LogLine> {
    logs::recent()
}

/// Returns the path, None - cancelled. `filter` - the file type's name in the UI language.
#[tauri::command(async)]
pub fn save_report(filter: String, window: tauri::WebviewWindow, app: AppHandle) -> Result<Option<String>, Msg> {
    let owner = window.hwnd().map(|h| h.0 as isize).unwrap_or(0);
    let name = format!("{}-report-{}.txt", crate::identity::NAME, chrono::Local::now().format("%Y-%m-%d_%H-%M"));
    let Some(path) = report::ask_path(owner, &name, &filter) else { return Ok(None) };
    let files = logs::report_files().map_err(storage)?;
    let mut out = std::fs::File::create(&path).map_err(storage)?;
    use std::io::Write;
    out.write_all(summary::text(&app).replace('\n', "\r\n").as_bytes()).map_err(storage)?;
    for file in files {
        let mut input = std::fs::File::open(file).map_err(storage)?;
        let len = input.metadata().map_err(storage)?.len();
        std::io::copy(&mut std::io::Read::take(&mut input, len), &mut out).map_err(storage)?;
    }
    log::info!("report saved: {}", path.display());
    Ok(Some(path.display().to_string()))
}
