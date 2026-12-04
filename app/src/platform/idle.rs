//! "Running" a game for Steam without the game: the program starts itself as `SteamCenter.exe --idle <appid> <pid>`.
//! That copy tells Steam it is the game (the `SteamAppId` variable), connects to the running Steam client through
//! `steamclient64.dll` of the installed Steam - the way Steam Achievement Manager does - and stays until the main
//! program closes its input (or exits); then it lets Steam go, as a game does when it quits. Steam counts the play
//! time and drops the cards, as for the game itself.
//!
//! No helper exe and no `steam_api64.dll`: the program stays one file. The connection itself is platform/steamclient.rs.

use std::os::windows::process::CommandExt;
use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

use windows::core::w;
use windows::Win32::Foundation::{CloseHandle, WAIT_OBJECT_0};
use windows::Win32::System::Registry::{RegGetValueW, HKEY_CURRENT_USER, RRF_RT_REG_SZ};
use windows::Win32::System::Threading::{OpenProcess, WaitForSingleObject, CREATE_NO_WINDOW, PROCESS_SYNCHRONIZE};

use super::steamclient::Steam;
use super::win32::from_wide;

pub const IDLE_ARG: &str = "--idle";

/// Why an idling copy ended at once (its exit code).
pub const EXIT_NO_STEAM: i32 = 2;
pub const EXIT_NOT_RUNNING: i32 = 3;

/// The installed Steam's folder (from the registry, as Steam writes it).
pub fn steam_dir() -> Option<PathBuf> {
    let mut buf = [0u16; 520];
    let mut size = (buf.len() * 2) as u32;
    unsafe {
        RegGetValueW(HKEY_CURRENT_USER, w!(r"Software\Valve\Steam"), w!("SteamPath"), RRF_RT_REG_SZ, None, Some(buf.as_mut_ptr().cast()), Some(&mut size))
            .ok()
            .ok()?;
    }
    let dir = PathBuf::from(from_wide(&buf).replace('/', "\\"));
    dir.join("steamclient64.dll").exists().then_some(dir)
}

/// Start an idling copy for `appid`. Closing its input (dropping `stdin`) asks it to end.
pub fn spawn(appid: u32) -> std::io::Result<Child> {
    Command::new(std::env::current_exe()?)
        .args([IDLE_ARG, &appid.to_string(), &std::process::id().to_string()])
        .stdin(Stdio::piped())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .creation_flags(CREATE_NO_WINDOW.0)
        .spawn()
}

/// Ask a copy to end (closing its input: it lets Steam go the way a game does on exit) and make sure it does.
pub fn end(mut c: Child, patience: Duration) {
    drop(c.stdin.take());
    let until = Instant::now() + patience;
    while Instant::now() < until {
        if matches!(c.try_wait(), Ok(Some(_))) {
            return;
        }
        std::thread::sleep(Duration::from_millis(100));
    }
    let _ = c.kill();
    let _ = c.wait();
}

/// The idling copy itself: `args` - [exe, --idle, appid, parent pid]. Returns the exit code.
pub fn child(args: &[String]) -> i32 {
    let (Some(appid), Some(parent)) = (args.get(2).and_then(|a| a.parse::<u32>().ok()), args.get(3).and_then(|p| p.parse::<u32>().ok()))
    else {
        return 1;
    };
    let steam = match Steam::connect(appid) {
        Ok(s) => s,
        Err(code) => return code,
    };
    // "Playing" until the program closes this copy's input, or ends itself.
    let asked = Arc::new(AtomicBool::new(false));
    let flag = asked.clone();
    std::thread::spawn(move || {
        let _ = std::io::copy(&mut std::io::stdin(), &mut std::io::sink());
        flag.store(true, Ordering::SeqCst);
    });
    unsafe {
        let parent = OpenProcess(PROCESS_SYNCHRONIZE, false, parent).ok();
        while !asked.load(Ordering::SeqCst) {
            match parent {
                Some(h) if WaitForSingleObject(h, 250) == WAIT_OBJECT_0 => break,
                Some(_) => {}
                None => std::thread::sleep(std::time::Duration::from_millis(250)),
            }
        }
        if let Some(h) = parent {
            let _ = CloseHandle(h);
        }
    }
    // Lets Steam go, as a game does when it quits.
    drop(steam);
    0
}
