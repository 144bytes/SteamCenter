//! The running Steam client, reached the way Steam Achievement Manager does: `steamclient64.dll` of the installed
//! Steam, its `ISteamClient` and the interfaces it hands out, called through their tables of methods. Used only by
//! the program's own copies that act as a game (`--idle`, `--stats`): `SteamAppId` makes the client take the copy
//! for that game.
//!
//! The places of methods in the tables are those of the interface versions asked for, which Steam keeps for old
//! games; each copy checks what it got before using it.

use std::ffi::{c_char, c_void, CStr};

use windows::core::{s, PCSTR, PCWSTR};
use windows::Win32::Foundation::{FARPROC, HMODULE};
use windows::Win32::System::LibraryLoader::{GetProcAddress, LoadLibraryExW, SetDllDirectoryW, LOAD_WITH_ALTERED_SEARCH_PATH};

use super::idle::{steam_dir, EXIT_NO_STEAM, EXIT_NOT_RUNNING};
use super::win32::wide;

type CreateInterface = unsafe extern "C" fn(*const c_char, *mut i32) -> *mut c_void;

/// ISteamClient's methods (their places never changed between the versions asked for).
mod client {
    pub const CREATE_STEAM_PIPE: usize = 0;
    pub const RELEASE_STEAM_PIPE: usize = 1;
    pub const CONNECT_TO_GLOBAL_USER: usize = 2;
    pub const RELEASE_USER: usize = 4;
    pub const GET_ISTEAM_USER: usize = 5;
    pub const GET_ISTEAM_UTILS: usize = 9;
    pub const GET_ISTEAM_USER_STATS: usize = 13;
}

/// A method of a C++ object: the `index`-th entry of its table.
///
/// # Safety
/// `object` is a live interface whose table has that entry, and `F` is the method's real signature.
pub unsafe fn method<F: Copy>(object: *mut c_void, index: usize) -> F {
    debug_assert_eq!(std::mem::size_of::<F>(), std::mem::size_of::<usize>());
    let table = *(object as *const *const usize);
    std::mem::transmute_copy(&*table.add(index))
}

/// A string Steam handed out (null - none).
///
/// # Safety
/// `p` is null or a zero-ended string that lives while it is read.
pub unsafe fn text(p: *const c_char) -> Option<String> {
    (!p.is_null()).then(|| CStr::from_ptr(p).to_string_lossy().into_owned())
}

/// A connection to the client as the game `SteamAppId` names; let go on drop.
pub struct Steam {
    lib: HMODULE,
    client: *mut c_void,
    pub pipe: i32,
    pub user: i32,
}

impl Steam {
    /// Connect as `appid`. The error is the copy's exit code: Steam is not installed, or not running.
    pub fn connect(appid: u32) -> Result<Self, i32> {
        std::env::set_var("SteamAppId", appid.to_string());
        std::env::set_var("SteamGameId", appid.to_string());
        let dir = steam_dir().ok_or(EXIT_NO_STEAM)?;
        unsafe {
            // steamclient64.dll loads its neighbours (tier0, vstdlib) from the Steam folder.
            let d = wide(&dir.to_string_lossy());
            let _ = SetDllDirectoryW(PCWSTR(d.as_ptr()));
            let dll = wide(&dir.join("steamclient64.dll").to_string_lossy());
            let lib = LoadLibraryExW(PCWSTR(dll.as_ptr()), None, LOAD_WITH_ALTERED_SEARCH_PATH).map_err(|_| EXIT_NO_STEAM)?;
            let create = GetProcAddress(lib, s!("CreateInterface")).ok_or(EXIT_NO_STEAM)?;
            let create: CreateInterface = std::mem::transmute(create);
            let client = ["SteamClient021\0", "SteamClient020\0", "SteamClient019\0", "SteamClient018\0", "SteamClient017\0"]
                .iter()
                .map(|v| create(v.as_ptr().cast(), std::ptr::null_mut()))
                .find(|c| !c.is_null())
                .ok_or(EXIT_NO_STEAM)?;
            let create_pipe: unsafe extern "system" fn(*mut c_void) -> i32 = method(client, client::CREATE_STEAM_PIPE);
            let pipe = create_pipe(client);
            if pipe == 0 {
                return Err(EXIT_NOT_RUNNING);
            }
            let connect: unsafe extern "system" fn(*mut c_void, i32) -> i32 = method(client, client::CONNECT_TO_GLOBAL_USER);
            let user = connect(client, pipe);
            let steam = Self { lib, client, pipe, user };
            if user == 0 {
                return Err(EXIT_NOT_RUNNING);
            }
            Ok(steam)
        }
    }

    /// An interface of the user (`GetISteamUser`, `GetISteamUserStats`...): null if this version is not given.
    fn user_interface(&self, index: usize, version: &CStr) -> *mut c_void {
        unsafe {
            let get: unsafe extern "system" fn(*mut c_void, i32, i32, *const c_char) -> *mut c_void = method(self.client, index);
            get(self.client, self.user, self.pipe, version.as_ptr())
        }
    }

    pub fn user_iface(&self, version: &CStr) -> Option<*mut c_void> {
        Some(self.user_interface(client::GET_ISTEAM_USER, version)).filter(|p| !p.is_null())
    }

    pub fn user_stats(&self, version: &CStr) -> Option<*mut c_void> {
        Some(self.user_interface(client::GET_ISTEAM_USER_STATS, version)).filter(|p| !p.is_null())
    }

    pub fn utils(&self, version: &CStr) -> Option<*mut c_void> {
        unsafe {
            let get: unsafe extern "system" fn(*mut c_void, i32, *const c_char) -> *mut c_void = method(self.client, client::GET_ISTEAM_UTILS);
            Some(get(self.client, self.pipe, version.as_ptr())).filter(|p| !p.is_null())
        }
    }

    /// A function `steamclient64.dll` exports by name.
    pub fn export(&self, name: PCSTR) -> FARPROC {
        unsafe { GetProcAddress(self.lib, name) }
    }
}

impl Drop for Steam {
    fn drop(&mut self) {
        unsafe {
            if self.user != 0 {
                let release_user: unsafe extern "system" fn(*mut c_void, i32, i32) = method(self.client, client::RELEASE_USER);
                release_user(self.client, self.pipe, self.user);
            }
            let release_pipe: unsafe extern "system" fn(*mut c_void, i32) -> u8 = method(self.client, client::RELEASE_STEAM_PIPE);
            release_pipe(self.client, self.pipe);
        }
    }
}
