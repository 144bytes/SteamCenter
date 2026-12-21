//! SHARED BACKEND LAYER - the same, byte for byte, in every app of the family (see SHARED.md);
//! what differs between the apps is read from identity.rs.
//!
//! The window's place between runs is GetWindowPlacement's normal place: Windows keeps it even while maximized.

use tauri::window::Color;
use tauri::{AppHandle, Manager, Theme, WebviewUrl, WebviewWindow, WebviewWindowBuilder, Window};
use windows::Win32::Foundation::{BOOL, COLORREF, HWND, RECT};
use windows::Win32::Graphics::Dwm::{DwmSetWindowAttribute, DWMWA_CAPTION_COLOR, DWMWA_USE_IMMERSIVE_DARK_MODE};
use windows::Win32::UI::Controls::{SetWindowThemeAttribute, WTA_NONCLIENT, WTA_OPTIONS, WTNCA_NODRAWCAPTION, WTNCA_NODRAWICON};
use windows::Win32::UI::WindowsAndMessaging::{
    GetWindowPlacement, SetWindowPlacement, SHOW_WINDOW_CMD, SW_HIDE, SW_SHOWMAXIMIZED, SW_SHOWMINIMIZED, SW_SHOWMINNOACTIVE, SW_SHOWNORMAL,
    WINDOWPLACEMENT, WPF_RESTORETOMAXIMIZED,
};

use crate::identity;
use crate::storage::paths::{self, WindowGeometry};

/// Hidden until `restore` puts it in place; the --bg background (#0A0A0A) before the page is drawn, so nothing flashes.
/// Made here rather than in tauri.conf.json: only the builder can put the browser data in the app's folder.
pub fn create_main(app: &AppHandle) -> tauri::Result<WebviewWindow> {
    let w = WebviewWindowBuilder::new(app, "main", WebviewUrl::App("index.html".into()))
        .title(identity::NAME)
        .inner_size(identity::WINDOW_SIZE.0, identity::WINDOW_SIZE.1)
        .min_inner_size(960.0, 600.0)
        .background_color(Color(0x0a, 0x0a, 0x0a, 0xff))
        // Dark whatever the Windows theme, and it stays so when the theme changes.
        .theme(Some(Theme::Dark))
        .center()
        .visible(false)
        .data_directory(paths::webview_dir())
        .build()?;
    if let Some(h) = hwnd(&w.as_ref().window()) {
        plain_title_bar(h);
    }
    Ok(w)
}

/// Windows' own title bar (snapping, snap layouts, system menu) without icon and title, which would repeat the
/// sidebar. On Windows 11 it takes the sidebar's colour (--bg-subtle #171717); Windows 10 ignores the colour.
fn plain_title_bar(h: HWND) {
    let bare = WTA_OPTIONS { dwFlags: WTNCA_NODRAWCAPTION | WTNCA_NODRAWICON, dwMask: WTNCA_NODRAWCAPTION | WTNCA_NODRAWICON };
    let dark = BOOL::from(true);
    // COLORREF is 0x00BBGGRR.
    let bg = COLORREF(0x0017_1717);
    unsafe {
        let _ = SetWindowThemeAttribute(h, WTA_NONCLIENT, (&bare as *const WTA_OPTIONS).cast(), size_of::<WTA_OPTIONS>() as u32);
        let _ = DwmSetWindowAttribute(h, DWMWA_USE_IMMERSIVE_DARK_MODE, (&dark as *const BOOL).cast(), size_of::<BOOL>() as u32);
        let _ = DwmSetWindowAttribute(h, DWMWA_CAPTION_COLOR, (&bg as *const COLORREF).cast(), size_of::<COLORREF>() as u32);
    }
}

fn hwnd(w: &Window) -> Option<HWND> {
    w.hwnd().ok().map(|h| HWND(h.0 as _))
}

/// Started by Windows (`--autostart`), the window stays minimized or in the tray instead of jumping at the user.
#[derive(Clone, Copy, PartialEq)]
#[allow(dead_code)] // Minimized and Hidden: only in the apps that start with Windows
pub enum Start {
    Normal,
    Minimized,
    Hidden,
}

/// Put the window where it was last time, if that place is still on a monitor.
pub fn restore(w: &WebviewWindow, start: Start) {
    let saved = paths::load_window().filter(|g| on_screen(w, g));
    let h = hwnd(&w.as_ref().window());
    if let (Some(g), Some(h)) = (saved, h) {
        let show = match start {
            Start::Normal if g.maximized => SW_SHOWMAXIMIZED,
            Start::Normal => SW_SHOWNORMAL,
            Start::Minimized => SW_SHOWMINNOACTIVE,
            Start::Hidden => SW_HIDE,
        };
        let place = WINDOWPLACEMENT {
            length: std::mem::size_of::<WINDOWPLACEMENT>() as u32,
            showCmd: show.0 as u32,
            flags: if g.maximized && start != Start::Normal { WPF_RESTORETOMAXIMIZED } else { Default::default() },
            rcNormalPosition: RECT { left: g.x, top: g.y, right: g.x + g.width as i32, bottom: g.y + g.height as i32 },
            ..Default::default()
        };
        unsafe {
            let _ = SetWindowPlacement(h, &place);
        }
    }
    match start {
        Start::Normal => {
            let _ = w.show();
            let _ = w.set_focus();
        }
        Start::Minimized => {
            let _ = w.minimize();
            let _ = w.show();
        }
        Start::Hidden => {}
    }
}

/// A monitor may be unplugged or its resolution changed since: the title bar must be on one of them.
fn on_screen(w: &WebviewWindow, g: &WindowGeometry) -> bool {
    let (x, y) = (g.x + 100, g.y + 15);
    w.available_monitors().unwrap_or_default().iter().any(|m| {
        let (p, s) = (m.position(), m.size());
        x >= p.x && y >= p.y && x < p.x + s.width as i32 && y < p.y + s.height as i32
    })
}

/// Remember the place if the window is on screen (hidden to the tray, it was remembered when it was hidden).
pub fn save_main(app: &AppHandle) {
    if let Some(w) = app.get_webview_window("main").filter(|w| w.is_visible().unwrap_or(false)) {
        save(&w.as_ref().window());
    }
}

pub fn save(w: &Window) {
    let Some(h) = hwnd(w) else { return };
    let mut place = WINDOWPLACEMENT { length: std::mem::size_of::<WINDOWPLACEMENT>() as u32, ..Default::default() };
    if unsafe { GetWindowPlacement(h, &mut place) }.is_err() {
        return;
    }
    let cmd = SHOW_WINDOW_CMD(place.showCmd as i32);
    let maximized = cmd == SW_SHOWMAXIMIZED || (cmd == SW_SHOWMINIMIZED && place.flags.contains(WPF_RESTORETOMAXIMIZED));
    let r = place.rcNormalPosition;
    let g = WindowGeometry { x: r.left, y: r.top, width: (r.right - r.left) as u32, height: (r.bottom - r.top) as u32, maximized };
    if let Err(e) = paths::save_window(&g) {
        log::warn!("could not save the window position: {e}");
    }
}
