//! The Memory page: find a number in a running game, narrow it down, write a new one. The finds live only in
//! memory - after the game restarts they mean nothing anyway.

use std::sync::Mutex;

use serde::Serialize;

use crate::error::{msg, msg_detail, msg_param, Msg};
use crate::platform::memory::{self, Find, Kind, MemError, Number};

/// More finds than this: the value is too common to narrow down (a 0 or a 1), the search says so.
const MAX_FINDS: usize = 5_000_000;
/// Finds shown with their values; more - the page asks to narrow them down first.
const SHOWN: usize = 100;

/// The search under way: the program and the places still holding the searched value.
struct Scan {
    pid: u32,
    finds: Vec<Find>,
}

static SCAN: Mutex<Option<Scan>> = Mutex::new(None);

#[derive(Serialize)]
pub struct FindView {
    pub address: usize,
    pub kind: Kind,
    /// None - no longer readable.
    pub value: Option<String>,
}

#[derive(Serialize)]
pub struct ScanView {
    pub pid: u32,
    pub found: usize,
    /// The finds with their values, when there are few enough to show.
    pub finds: Vec<FindView>,
}

fn error(e: MemError) -> Msg {
    match e {
        MemError::Denied => msg("err.mem_denied"),
        MemError::Gone => msg("err.mem_gone"),
        MemError::Write(d) => msg_detail("err.mem_write", d),
    }
}

/// Why `kind` can't hold the number, with the range it can; the page refuses in the same words.
fn misfit(kind: Kind) -> Msg {
    let (code, min, max) = match kind {
        Kind::I16 => ("err.mem_whole", i16::MIN.to_string(), i16::MAX.to_string()),
        Kind::I32 => ("err.mem_whole", i32::MIN.to_string(), i32::MAX.to_string()),
        Kind::I64 => ("err.mem_whole", i64::MIN.to_string(), i64::MAX.to_string()),
        Kind::F32 => ("err.mem_range", "-3.4e38".into(), "3.4e38".into()),
        // Any number `parse` takes fits.
        Kind::F64 => return msg("err.mem_value"),
    };
    let mut m = msg_param(code, "min", min);
    m.params.insert("max".into(), max.into());
    m
}

fn view(pid: u32, finds: &[Find]) -> Result<ScanView, Msg> {
    let shown: Vec<FindView> = if finds.len() <= SHOWN {
        let values = memory::values(pid, finds).map_err(error)?;
        finds.iter().zip(values).map(|(f, value)| FindView { address: f.address, kind: f.kind, value }).collect()
    } else {
        Vec::new()
    };
    Ok(ScanView { pid, found: finds.len(), finds: shown })
}

#[tauri::command(async)]
pub fn mem_processes() -> Vec<memory::Process> {
    memory::processes()
}

/// Search `pid` for `value`: among the previous finds (`next`), or anew as `kind` (None - all kinds).
#[tauri::command(async)]
pub fn mem_scan(pid: u32, value: String, kind: Option<Kind>, next: bool) -> Result<ScanView, Msg> {
    let n = Number::parse(&value).ok_or_else(|| msg("err.mem_value"))?;
    if let Some(k) = kind.filter(|k| !k.holds(&n)) {
        return Err(misfit(k));
    }
    let kinds = kind.map_or(Kind::ALL.to_vec(), |k| vec![k]);
    let previous = SCAN.lock().unwrap().take().filter(|s| next && s.pid == pid);
    let finds = match previous {
        Some(s) => memory::next_scan(pid, &s.finds, &n).map_err(error)?,
        None => memory::first_scan(pid, &kinds, &n, MAX_FINDS).map_err(error)?.ok_or_else(|| msg("err.mem_too_many"))?,
    };
    log::info!("memory: {} search in pid {pid}: {} found", if next { "next" } else { "first" }, finds.len());
    let v = view(pid, &finds)?;
    *SCAN.lock().unwrap() = Some(Scan { pid, finds });
    Ok(v)
}

/// The search under way as it is now: the program changes the values on its own (a game puts back a written one).
#[tauri::command(async)]
pub fn mem_values(pid: u32) -> Result<ScanView, Msg> {
    let finds = match SCAN.lock().unwrap().as_ref() {
        Some(s) if s.pid == pid => s.finds.clone(),
        _ => return Err(msg("err.mem_gone")),
    };
    view(pid, &finds)
}

/// Write `value` at one of the finds, as its kind keeps it.
#[tauri::command(async)]
pub fn mem_write(pid: u32, address: usize, kind: Kind, value: String) -> Result<ScanView, Msg> {
    let n = Number::parse(&value).ok_or_else(|| msg("err.mem_value"))?;
    let at = Find { address, kind };
    let finds = match SCAN.lock().unwrap().as_ref() {
        Some(s) if s.pid == pid && s.finds.contains(&at) => s.finds.clone(),
        _ => return Err(msg("err.mem_gone")),
    };
    memory::write(pid, at, &n).map_err(|e| e.map_or_else(|| misfit(kind), error))?;
    log::info!("memory: wrote {value} in pid {pid}");
    view(pid, &finds)
}
