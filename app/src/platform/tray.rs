//! SHARED BACKEND LAYER - the same, byte for byte, in every app of the family (see SHARED.md);
//! what differs between the apps is read from identity.rs.
//!
//! Right click shows our own menu, a borderless window drawn by the frontend (the native tray menu can't be styled).
//! It never takes focus - that would close the taskbar's hidden icons panel - so a mouse hook closes it on any press
//! outside it. The icon follows the taskbar's theme: `tray-dark.ico` / `tray-light.ico`.

use std::io::Cursor;
use std::sync::atomic::{AtomicBool, AtomicIsize, Ordering};
use std::sync::OnceLock;

use tauri::image::Image;
use tauri::tray::{MouseButton, MouseButtonState, TrayIcon, TrayIconBuilder, TrayIconEvent};
use tauri::{AppHandle, Manager, PhysicalPosition, WebviewUrl, WebviewWindowBuilder, Window, WindowEvent};
use windows::core::{w, PCWSTR};
use windows::Win32::Foundation::{BOOL, HANDLE, HWND, LPARAM, LRESULT, POINT, RECT, WPARAM};
use windows::Win32::System::Registry::{
    RegCloseKey, RegGetValueW, RegNotifyChangeKeyValue, RegOpenKeyExW, HKEY, HKEY_CURRENT_USER, KEY_NOTIFY, KEY_READ,
    REG_NOTIFY_CHANGE_LAST_SET, RRF_RT_REG_DWORD,
};
use windows::Win32::UI::WindowsAndMessaging::{
    CallNextHookEx, GetMessageW, GetSystemMetrics, GetWindowRect, PostQuitMessage, SetWindowsHookExW, UnhookWindowsHookEx, MSG,
    MSLLHOOKSTRUCT, SM_CXSMICON, WH_MOUSE_LL, WM_LBUTTONDOWN, WM_MBUTTONDOWN, WM_RBUTTONDOWN, WM_XBUTTONDOWN,
};

const MENU: &str = "tray-menu";
/// Logical pixels: two items, as `.tray-menu` draws them.
const MENU_SIZE: (f64, f64) = (180.0, 84.0);

static APP: OnceLock<AppHandle> = OnceLock::new();
/// The hook reads the menu's place directly, without a trip to the main thread.
static MENU_HWND: AtomicIsize = AtomicIsize::new(0);
static OPEN: AtomicBool = AtomicBool::new(false);
static WATCHING: AtomicBool = AtomicBool::new(false);
static TRAY: OnceLock<TrayIcon> = OnceLock::new();

pub fn create(app: &AppHandle) -> tauri::Result<()> {
    let _ = APP.set(app.clone());
    // Made once and kept hidden; the frontend draws it for `#tray-menu`.
    let menu = WebviewWindowBuilder::new(app, MENU, WebviewUrl::App("index.html#tray-menu".into()))
        .title(crate::identity::NAME)
        .inner_size(MENU_SIZE.0, MENU_SIZE.1)
        .decorations(false)
        .resizable(false)
        .skip_taskbar(true)
        .always_on_top(true)
        .focusable(false)
        .focused(false)
        .visible(false)
        .data_directory(crate::storage::paths::webview_dir())
        .build()?;
    MENU_HWND.store(menu.hwnd()?.0 as isize, Ordering::SeqCst);
    let mut tray = TrayIconBuilder::new().tooltip(crate::identity::NAME).show_menu_on_left_click(false).on_tray_icon_event(|t, e| {
        if let TrayIconEvent::Click { button, button_state: MouseButtonState::Up, position, .. } = e {
            match button {
                MouseButton::Left => show_main(t.app_handle()),
                MouseButton::Right => show_menu(t.app_handle(), position),
                _ => {}
            }
        }
    });
    if let Some(icon) = tray_icon().or_else(|| app.default_window_icon().cloned()) {
        tray = tray.icon(icon);
    }
    let tray = tray.build(app)?;
    let _ = TRAY.set(tray.clone());
    follow_theme(tray);
    Ok(())
}

/// The app's name by default; an app may say there what it is doing ("on: 4 of 12").
#[allow(dead_code)] // only in the apps that use it
pub fn set_tooltip(text: &str) {
    if let Some(t) = TRAY.get() {
        let _ = t.set_tooltip(Some(text));
    }
}

/// Frames 16, 20, 24, 32 (100 to 200 % scale).
static FOR_DARK: &[u8] = include_bytes!("../../icons/tray-dark.ico");
static FOR_LIGHT: &[u8] = include_bytes!("../../icons/tray-light.ico");
const PERSONALIZE: PCWSTR = w!(r"Software\Microsoft\Windows\CurrentVersion\Themes\Personalize");

/// The taskbar is light: `SystemUsesLightTheme` (the apps' own theme, `AppsUseLightTheme`, is another setting).
fn taskbar_light() -> bool {
    let (mut v, mut size) = (0u32, 4u32);
    let r = unsafe {
        RegGetValueW(HKEY_CURRENT_USER, PERSONALIZE, w!("SystemUsesLightTheme"), RRF_RT_REG_DWORD, None,
                     Some((&mut v as *mut u32).cast()), Some(&mut size))
    };
    r.is_ok() && v == 1
}

fn tray_icon() -> Option<Image<'static>> {
    let size = unsafe { GetSystemMetrics(SM_CXSMICON) }.max(16) as u32;
    frame(if taskbar_light() { FOR_LIGHT } else { FOR_DARK }, size)
}

/// The PNG frame for `size` pixels, else the nearest larger one.
fn frame(ico: &[u8], size: u32) -> Option<Image<'static>> {
    let count = u16::from_le_bytes([*ico.get(4)?, *ico.get(5)?]) as usize;
    let mut best: Option<(u32, usize, usize)> = None;
    for i in 0..count {
        let e = ico.get(6 + i * 16..6 + (i + 1) * 16)?;
        let side = if e[0] == 0 { 256 } else { e[0] as u32 };
        let len = u32::from_le_bytes(e[8..12].try_into().ok()?) as usize;
        let at = u32::from_le_bytes(e[12..16].try_into().ok()?) as usize;
        let better = match best {
            None => true,
            Some((b, ..)) => (side >= size && (b < size || side < b)) || (b < size && side > b),
        };
        if better {
            best = Some((side, at, len));
        }
    }
    let (_, at, len) = best?;
    let mut png = png::Decoder::new(Cursor::new(ico.get(at..at + len)?));
    png.set_transformations(png::Transformations::normalize_to_color8());
    let mut png = png.read_info().ok()?;
    let mut rgba = vec![0; png.output_buffer_size()?];
    let info = png.next_frame(&mut rgba).ok()?;
    if info.color_type != png::ColorType::Rgba {
        return None;
    }
    rgba.truncate(info.buffer_size());
    Some(Image::new_owned(rgba, info.width, info.height))
}

/// Windows says when the theme's key changes: the tray icon is redrawn for the taskbar's theme.
fn follow_theme(tray: TrayIcon) {
    std::thread::spawn(move || unsafe {
        let mut key = HKEY::default();
        if RegOpenKeyExW(HKEY_CURRENT_USER, PERSONALIZE, 0, KEY_NOTIFY | KEY_READ, &mut key).is_err() {
            return;
        }
        let mut light = taskbar_light();
        while RegNotifyChangeKeyValue(key, BOOL(0), REG_NOTIFY_CHANGE_LAST_SET, HANDLE::default(), BOOL(0)).is_ok() {
            if taskbar_light() != light {
                light = !light;
                if let Some(icon) = tray_icon() {
                    let _ = tray.set_icon(Some(icon));
                }
            }
        }
        let _ = RegCloseKey(key);
    });
}

pub fn show_main(app: &AppHandle) {
    hide_menu(app);
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.unminimize();
        let _ = w.show();
        let _ = w.set_focus();
    }
}

/// Above and to the left of the pointer (the taskbar is usually at the bottom right), inside its monitor.
fn show_menu(app: &AppHandle, at: PhysicalPosition<f64>) {
    let (Some(menu), Ok(Some(mon))) = (app.get_webview_window(MENU), app.monitor_from_point(at.x, at.y)) else { return };
    let (w, h) = (MENU_SIZE.0 * mon.scale_factor(), MENU_SIZE.1 * mon.scale_factor());
    let (left, top) = (mon.position().x as f64, mon.position().y as f64);
    let x = if at.x - w >= left { at.x - w } else { at.x };
    let y = if at.y - h >= top { at.y - h } else { at.y };
    let _ = menu.set_position(PhysicalPosition::new(x, y));
    let _ = menu.show();
    OPEN.store(true, Ordering::SeqCst);
    if !WATCHING.swap(true, Ordering::SeqCst) {
        std::thread::spawn(watch_clicks);
    }
}

fn hide_menu(app: &AppHandle) {
    OPEN.store(false, Ordering::SeqCst);
    if let Some(m) = app.get_webview_window(MENU) {
        let _ = m.hide();
    }
}

/// Lives while the menu is open; the hook leaves at the first mouse event after it closes.
fn watch_clicks() {
    unsafe {
        let Ok(hook) = SetWindowsHookExW(WH_MOUSE_LL, Some(on_mouse), None, 0) else {
            WATCHING.store(false, Ordering::SeqCst);
            return;
        };
        let mut msg = MSG::default();
        while GetMessageW(&mut msg, None, 0, 0).as_bool() {}
        let _ = UnhookWindowsHookEx(hook);
    }
}

unsafe extern "system" fn on_mouse(code: i32, wparam: WPARAM, lparam: LPARAM) -> LRESULT {
    if !OPEN.load(Ordering::SeqCst) {
        // Closed: leave - unless it was opened again just now and counts on this thread (`show_menu` saw it running).
        WATCHING.store(false, Ordering::SeqCst);
        if !OPEN.load(Ordering::SeqCst) || WATCHING.swap(true, Ordering::SeqCst) {
            PostQuitMessage(0);
        }
    } else if let (true, Some(app)) = (code >= 0, APP.get()) {
        let press = matches!(wparam.0 as u32, WM_LBUTTONDOWN | WM_RBUTTONDOWN | WM_MBUTTONDOWN | WM_XBUTTONDOWN);
        if press && !inside_menu((*(lparam.0 as *const MSLLHOOKSTRUCT)).pt) {
            hide_menu(app);
        }
    }
    CallNextHookEx(None, code, wparam, lparam)
}

fn inside_menu(pt: POINT) -> bool {
    let mut r = RECT::default();
    let hwnd = HWND(MENU_HWND.load(Ordering::SeqCst) as *mut _);
    unsafe { GetWindowRect(hwnd, &mut r) }.is_ok() && (r.left..r.right).contains(&pt.x) && (r.top..r.bottom).contains(&pt.y)
}

/// Closing the main window hides it to the tray, or quits when "Minimize to tray on close" is off; the menu only hides.
pub fn on_window_event(w: &Window, e: &WindowEvent) {
    let WindowEvent::CloseRequested { api, .. } = e else { return };
    match w.label() {
        "main" => {
            api.prevent_close();
            if crate::identity::close_to_tray(w.app_handle()) {
                crate::identity::before_hide(w.app_handle());
                crate::platform::window::save(w);
                let _ = w.hide();
            } else {
                crate::identity::quit(w.app_handle());
            }
        }
        MENU => {
            api.prevent_close();
            hide_menu(w.app_handle());
        }
        _ => {}
    }
}
