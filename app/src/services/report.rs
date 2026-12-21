//! SHARED BACKEND LAYER - the same, byte for byte, in every app of the family (see SHARED.md);
//! what differs between the apps is read from identity.rs.
//!
//! A .txt file, not the clipboard: the full log goes in. The head is the app's own (services/summary.rs).

use std::path::PathBuf;

use windows::core::{w, PCWSTR, PWSTR};
use windows::Win32::Foundation::HWND;
use windows::Win32::System::Com::{CoInitializeEx, CoUninitialize, COINIT_APARTMENTTHREADED};
use windows::Win32::UI::Controls::Dialogs::{
    GetSaveFileNameW, OFN_NOCHANGEDIR, OFN_OVERWRITEPROMPT, OFN_PATHMUSTEXIST, OPENFILENAMEW,
};
use windows::Win32::UI::Shell::FOLDERID_Desktop;

use crate::platform::win32::{from_wide, known_folder, wide};

/// On its own thread (it needs COM), modal to `owner`. None - the user cancelled.
pub fn ask_path(owner: isize, default_name: &str, filter_name: &str) -> Option<PathBuf> {
    let default_name = default_name.to_string();
    // `wide` adds the final \0 that ends the list.
    let filter = wide(&format!("{filter_name} (*.txt)\0*.txt\0"));
    std::thread::spawn(move || unsafe {
        let com = CoInitializeEx(None, COINIT_APARTMENTTHREADED).is_ok();
        let mut file = [0u16; 1024];
        for (i, c) in default_name.encode_utf16().take(file.len() - 1).enumerate() {
            file[i] = c;
        }
        let desktop = wide(&known_folder(&FOLDERID_Desktop).unwrap_or_default().to_string_lossy());
        let mut ofn = OPENFILENAMEW {
            lStructSize: std::mem::size_of::<OPENFILENAMEW>() as u32,
            hwndOwner: HWND(owner as *mut _),
            lpstrFilter: PCWSTR(filter.as_ptr()),
            lpstrFile: PWSTR(file.as_mut_ptr()),
            nMaxFile: file.len() as u32,
            lpstrInitialDir: PCWSTR(desktop.as_ptr()),
            lpstrDefExt: w!("txt"),
            Flags: OFN_OVERWRITEPROMPT | OFN_PATHMUSTEXIST | OFN_NOCHANGEDIR,
            ..Default::default()
        };
        let chosen = GetSaveFileNameW(&mut ofn).as_bool();
        if com {
            CoUninitialize();
        }
        chosen.then(|| PathBuf::from(from_wide(&file)))
    })
    .join()
    .ok()
    .flatten()
}
