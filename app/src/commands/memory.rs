//! The Memory page: find a number in a running game, narrow it down, write a new one. The finds live only in
//! memory - after the game restarts they mean nothing anyway.

use std::sync::Mutex;

use serde::Serialize;

use crate::error::{msg, msg_detail, Msg};
use crate::platform::memory::{self, MemError};

/// More finds than this: the value is too common to narrow down (a 0 or a 1), the search says so.
const MAX_FINDS: usize = 5_000_000;
/// Finds shown with their values; more - the page asks to narrow them down first.
const SHOWN: usize = 100;

/// The search under way: the program and the addresses still holding the searched value.
struct Scan {
    pid: u32,
    finds: Vec<usize>,
}

static SCAN: Mutex<Option<Scan>> = Mutex::new(None);

#[derive(Serialize)]
pub struct FindView {
    pub address: usize,
    /// None - no longer readable.
    pub value: Option<i32>,
}

/// What the page shows of the search.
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

fn view(pid: u32, finds: &[usize]) -> Result<ScanView, Msg> {
    let shown: Vec<FindView> = if finds.len() <= SHOWN {
        let values = memory::values(pid, finds).map_err(error)?;
        finds.iter().zip(values).map(|(&address, value)| FindView { address, value }).collect()
    } else {
        Vec::new()
    };
    Ok(ScanView { pid, found: finds.len(), finds: shown })
}

#[tauri::command(async)]
pub fn mem_processes() -> Vec<memory::Process> {
    memory::processes()
}

/// Search `pid` for `value`: among the previous finds (`next`), or anew.
#[tauri::command(async)]
pub fn mem_scan(pid: u32, value: i64, next: bool) -> Result<ScanView, Msg> {
    let value = i32::try_from(value).map_err(|_| msg("err.mem_value"))?;
    let previous = SCAN.lock().unwrap().take().filter(|s| next && s.pid == pid);
    let finds = match previous {
        Some(s) => memory::next_scan(pid, &s.finds, value).map_err(error)?,
        None => memory::first_scan(pid, value, MAX_FINDS).map_err(error)?.ok_or_else(|| msg("err.mem_too_many"))?,
    };
    log::info!("memory: {} search in pid {pid}: {} found", if next { "next" } else { "first" }, finds.len());
    let v = view(pid, &finds)?;
    *SCAN.lock().unwrap() = Some(Scan { pid, finds });
    Ok(v)
}

/// Write `value` at one of the finds.
#[tauri::command(async)]
pub fn mem_write(pid: u32, address: usize, value: i64) -> Result<ScanView, Msg> {
    let value = i32::try_from(value).map_err(|_| msg("err.mem_value"))?;
    let finds = match SCAN.lock().unwrap().as_ref() {
        Some(s) if s.pid == pid && s.finds.contains(&address) => s.finds.clone(),
        _ => return Err(msg("err.mem_gone")),
    };
    memory::write(pid, address, value).map_err(error)?;
    log::info!("memory: wrote {value} in pid {pid}");
    view(pid, &finds)
}
