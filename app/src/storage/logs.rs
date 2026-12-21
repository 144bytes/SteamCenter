//! SHARED BACKEND LAYER - the same, byte for byte, in every app of the family (see SHARED.md);
//! what differs between the apps is read from identity.rs.
//!
//! One file per local day, today and the preceding 13 days. Passwords, tokens, keys and codes never get here.
//! One entry is one line: `2026-11-15 14:02:11 WARNING [update] message`.

use chrono::NaiveDate;
use std::path::{Path, PathBuf};
use std::collections::VecDeque;
use std::fs::{File, OpenOptions};
use std::io::Write;
use std::sync::{Mutex, OnceLock};

use serde::Serialize;
use tauri::{AppHandle, Emitter};

const KEEP_LINES: usize = 1500;
const DAY: &str = "%d.%m.%Y.log";

#[derive(Debug, Clone, Serialize)]
pub struct LogLine {
    pub ts: String,
    pub level: &'static str,
    pub module: String,
    pub message: String,
}

static LINES: Mutex<VecDeque<LogLine>> = Mutex::new(VecDeque::new());
static FILE: Mutex<Option<(File, NaiveDate)>> = Mutex::new(None);
static APP: OnceLock<AppHandle> = OnceLock::new();

pub fn attach(app: AppHandle) {
    let _ = APP.set(app);
}

pub fn recent() -> Vec<LogLine> {
    LINES.lock().unwrap().iter().cloned().collect()
}

fn level_name(level: log::Level) -> &'static str {
    match level {
        log::Level::Error => "ERROR",
        log::Level::Warn => "WARNING",
        _ => "INFO",
    }
}

/// The last part of the module path (or the explicit target); the crate root is "main".
fn module_name(target: &str) -> String {
    if target == env!("CARGO_CRATE_NAME") {
        return "main".to_string();
    }
    target.rsplit("::").next().unwrap_or(target).to_string()
}

/// Text from outside may span lines; the log keeps one entry per line.
fn one_line(text: String) -> String {
    if text.contains(['\r', '\n']) {
        text.split_whitespace().collect::<Vec<_>>().join(" ")
    } else {
        text
    }
}

fn daily_files(dir: &Path, today: NaiveDate, prune: bool) -> std::io::Result<Vec<PathBuf>> {
    let mut files = Vec::new();
    for entry in std::fs::read_dir(dir)? {
        let entry = entry?;
        if !entry.file_type()?.is_file() { continue; }
        let name = entry.file_name();
        let Some(name) = name.to_str() else { continue };
        let Ok(date) = NaiveDate::parse_from_str(name, DAY) else { continue };
        if date.format(DAY).to_string() != name { continue; }
        let age = (today - date).num_days();
        if age >= 14 {
            if prune { std::fs::remove_file(entry.path())?; }
        } else {
            files.push((date, entry.path()));
        }
    }
    files.sort_by_key(|f| f.0);
    // Clock rollback can leave future dates. Reserve a slot for today.
    if prune {
        let limit = if files.iter().any(|(date, _)| *date == today) { 14 } else { 13 };
        while files.len() > limit {
            let index = usize::from(files[0].0 == today);
            std::fs::remove_file(&files[index].1)?;
            files.remove(index);
        }
    }
    Ok(files.into_iter().filter(|(day, _)| *day <= today).map(|(_, path)| path).collect())
}

pub fn report_files() -> std::io::Result<Vec<PathBuf>> {
    daily_files(&crate::storage::paths::log_dir(), chrono::Local::now().date_naive(), false)
}

fn append(dir: &Path, current: &mut Option<(File, NaiveDate)>, date: NaiveDate, text: &str) -> std::io::Result<()> {
    if current.as_ref().map(|(_, day)| *day) != Some(date) {
        *current = None;
        std::fs::create_dir_all(dir)?;
        daily_files(dir, date, true)?;
        let file = OpenOptions::new().create(true).append(true).open(dir.join(date.format(DAY).to_string()))?;
        *current = Some((file, date));
    }
    if let Some((file, _)) = current { file.write_all(text.as_bytes())?; }
    Ok(())
}

struct Logger;

impl log::Log for Logger {
    fn enabled(&self, m: &log::Metadata) -> bool {
        m.level() <= log::Level::Info
    }

    fn log(&self, r: &log::Record) {
        if !self.enabled(r.metadata()) {
            return;
        }
        let mut current = FILE.lock().unwrap();
        let now = chrono::Local::now();
        let line = LogLine {
            ts: now.format("%H:%M:%S").to_string(),
            level: level_name(r.level()),
            module: module_name(r.target()),
            message: one_line(r.args().to_string()),
        };
        if let Err(err) = append(&crate::storage::paths::log_dir(), &mut current, now.date_naive(), &format!("{} {:<7} [{}] {}\r\n", now.format("%Y-%m-%d %H:%M:%S"), line.level, line.module, line.message)) {
            eprintln!("Cannot append log: {err}");
        }
        drop(current);
        {
            let mut l = LINES.lock().unwrap();
            l.push_back(line.clone());
            while l.len() > KEEP_LINES {
                l.pop_front();
            }
        }
        if let Some(app) = APP.get() {
            let _ = app.emit_to("main", "log", &line);
        }
    }

    fn flush(&self) {}
}

/// The first thing in `main`: what happens while the data is read gets into the log too.
pub fn init() {
    let dir = crate::storage::paths::log_dir();
    if std::fs::create_dir_all(&dir).is_ok() {
        let _ = daily_files(&dir, chrono::Local::now().date_naive(), true);
    }
    if log::set_logger(&Logger).is_ok() {
        log::set_max_level(log::LevelFilter::Info);
        // A panic in a background task would end it without a word: the log keeps the reason.
        std::panic::set_hook(Box::new(|p| log::error!("internal error: {p}")));
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn entries_are_one_line_with_a_module() {
        assert_eq!(module_name(concat!(env!("CARGO_CRATE_NAME"), "::commands::update")), "update");
        assert_eq!(module_name(env!("CARGO_CRATE_NAME")), "main");
        assert_eq!(module_name("net"), "net");
        assert_eq!(one_line("first line\r\n  second\nthird".into()), "first line second third");
        assert_eq!(one_line("kept  as is".into()), "kept  as is");
    }

    #[test]
    fn daily_retention_rollover_and_restart() {
        let dir = std::env::temp_dir().join(format!("log-test-{}-{}", std::process::id(), chrono::Utc::now().timestamp_micros()));
        std::fs::create_dir(&dir).unwrap();
        let today = NaiveDate::from_ymd_opt(2027, 1, 3).unwrap();
        let mut current = None;
        for age in (0..=15).rev() {
            append(&dir, &mut current, today - chrono::Duration::days(age), "a").unwrap();
        }
        drop(current);
        append(&dir, &mut None, today, "b").unwrap();
        let files = daily_files(&dir, today, false).unwrap();
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 14);
        assert_eq!(files.len(), 14);
        assert!(files[0].ends_with("21.12.2026.log"));
        assert_eq!(std::fs::read_to_string(dir.join("03.01.2027.log")).unwrap(), "ab");
        append(&dir, &mut None, today - chrono::Duration::days(20), "rollback").unwrap();
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 14);
        for name in ["notes.log", "31.02.2025.log", "1.1.2024.log"] {
            std::fs::write(dir.join(name), "keep").unwrap();
        }
        assert!(daily_files(&dir, today + chrono::Duration::days(14), true).unwrap().is_empty());
        assert_eq!(std::fs::read_dir(&dir).unwrap().count(), 3);
        std::fs::remove_dir_all(dir).unwrap();
    }
}
