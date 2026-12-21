//! Signing in to Steam: Steam's own sign-in page in a window of the app. The user types the password, Steam Guard
//! code or scans the QR code there - the app never sees them. Once Steam sets the `steamLoginSecure` cookie, the
//! window goes and the app trades the cookie for the web session's access token. The Steam Community (badges, for the
//! cards) has a cookie of its own: the window, now unseen, waits for it a little longer. If Steam doesn't pass the
//! sign-in on to the community, the Cards page asks for it.
//!
//! The page is a remote one: the window gets no IPC (see capabilities/default.json). Its cookies stay in the app's
//! browser data, so an expired sign-in is renewed unseen on the next start while Steam still remembers the device.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use steamcenter_steam::Token;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindow, WebviewWindowBuilder};

use crate::error::{msg, msg_detail, steam, Msg};
use crate::services::account;
use crate::state::{notice, notify, Shared};
use crate::storage::paths::webview_dir;

pub const LABEL: &str = "steam-login";
const START: &str = "https://store.steampowered.com/login/?redir=account%2F&redir_ssl=1";
/// The Steam Community's own badges: signed in, Steam shows them (at /id/<name>/ or /profiles/<id>/), otherwise it
/// sends the window to the community's sign-in and back here after it.
const COMMUNITY_START: &str = "https://steamcommunity.com/my/badges/";
const STORE_SITE: &str = "https://store.steampowered.com/";
const COMMUNITY_SITE: &str = "https://steamcommunity.com/";
/// Unseen renewal gives up after this: Steam wants the password again, the user signs in when they choose to.
const SILENT_LIMIT: Duration = Duration::from_secs(25);
/// A forgotten sign-in window closes by itself.
const LIMIT: Duration = Duration::from_secs(15 * 60);
/// After the first site's cookie, how long Steam gets to pass the sign-in on to the other site (it does that from the
/// sign-in page after the cookie of the first one is set: closing the window at once loses it).
const TRANSFER: Duration = Duration::from_secs(10);

/// The badges are read again once the community's sign-in is done (it was asked for by the Cards page).
static CARDS_AFTER: AtomicBool = AtomicBool::new(false);
/// The window was shown: an unseen renewal the user then asks to sign in through is no longer cut short.
static SHOWN: AtomicBool = AtomicBool::new(false);

/// Open the sign-in window (or bring it forward). `silent` - renew an expired sign-in without showing anything.
pub fn open(app: &AppHandle, silent: bool) -> Result<(), Msg> {
    open_at(app, START, silent)
}

/// For the badges; the Cards page is read again once it is done.
pub fn open_community(app: &AppHandle) -> Result<(), Msg> {
    CARDS_AFTER.store(true, Ordering::SeqCst);
    if let Some(w) = app.get_webview_window(LABEL) {
        SHOWN.store(true, Ordering::SeqCst);
        let _ = w.navigate(COMMUNITY_START.parse().expect("valid URL"));
        let _ = w.show();
        let _ = w.set_focus();
        return Ok(());
    }
    open_at(app, COMMUNITY_START, false)
}

fn open_at(app: &AppHandle, start: &str, silent: bool) -> Result<(), Msg> {
    if let Some(w) = app.get_webview_window(LABEL) {
        if !silent {
            SHOWN.store(true, Ordering::SeqCst);
            let _ = w.show();
            let _ = w.set_focus();
        }
        return Ok(());
    }
    WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(start.parse().expect("valid URL")))
        .title("Steam - SteamCenter")
        .inner_size(560.0, 780.0)
        .center()
        .visible(!silent)
        .data_directory(webview_dir())
        .build()
        .map_err(|e| msg_detail("err.sign_in", e))?;
    SHOWN.store(!silent, Ordering::SeqCst);
    app.state::<Shared>().lock().unwrap().signing_in = true;
    notify(app);
    log::info!("Steam sign-in window opened{}", if silent { " (renewing unseen)" } else { "" });
    let app = app.clone();
    std::thread::spawn(move || watch(app, silent));
    Ok(())
}

/// Wait for the sign-in of the store (the API token) and of the community (the badges), while the window is open. As
/// soon as the user has what they came for, the window hides: someone Steam already knows has nothing to do in it.
/// Runs on its own thread: reading cookies from a command or an event handler deadlocks WebView2.
fn watch(app: AppHandle, silent: bool) {
    let started = Instant::now();
    let (mut store, mut community) = (None, None);
    // The community is signed in: its cookie, or Steam shows the window one's own community page.
    let mut community_ok = false;
    let mut first: Option<Instant> = None;
    let mut sent_to_community: Option<Instant> = None;
    let mut finished = false;
    loop {
        std::thread::sleep(Duration::from_millis(500));
        let Some(w) = app.get_webview_window(LABEL) else { break };
        store = live_cookie(&w, STORE_SITE).or(store);
        community = live_cookie(&w, COMMUNITY_SITE).or(community);
        community_ok = community_ok || community.is_some() || own_community_page(&w);
        let for_cards = CARDS_AFTER.load(Ordering::SeqCst);
        if (if for_cards { community_ok } else { store.is_some() }) && SHOWN.swap(false, Ordering::SeqCst) {
            let _ = w.hide();
        }
        if store.is_some() && !finished {
            finished = true;
            finish(&app, store.as_deref(), community.as_deref());
        }
        if store.is_some() && community_ok {
            break;
        }
        let unseen = !SHOWN.load(Ordering::SeqCst);
        if started.elapsed() > LIMIT {
            break;
        }
        if store.is_none() && !community_ok {
            if unseen && started.elapsed() > SILENT_LIMIT {
                break;
            }
            continue;
        }
        if first.get_or_insert_with(Instant::now).elapsed() < TRANSFER {
            continue;
        }
        if community_ok || silent && unseen {
            // The store didn't get it: its token comes from the community's cookie. Renewed unseen: the library works,
            // the Cards page asks for the community when it needs it.
            break;
        }
        // The community is what the user is signing in to right now: the page is left alone.
        if for_cards {
            continue;
        }
        match sent_to_community {
            // Steam did not pass the sign-in on: its own pages may do it when the community is opened.
            None => {
                sent_to_community = Some(Instant::now());
                let _ = w.navigate(COMMUNITY_START.parse().expect("valid URL"));
            }
            Some(at) if at.elapsed() > TRANSFER => break,
            Some(_) => {}
        }
    }
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.close();
    }
    app.state::<Shared>().lock().unwrap().signing_in = false;
    let cards_after = CARDS_AFTER.swap(false, Ordering::SeqCst);
    if store.is_some() || community_ok {
        log::info!("signed in: store {}, community {}", yes(store.is_some()), yes(community_ok));
    }
    if !finished {
        if community.is_some() {
            finish(&app, None, community.as_deref());
        } else if silent && !SHOWN.load(Ordering::SeqCst) {
            log::info!("the sign-in could not be renewed unseen: Steam wants it again");
            notice(&app, "err", msg("err.session_expired"));
        } else {
            log::info!("Steam sign-in window closed without signing in");
        }
    }
    notify(&app);
    if cards_after && community_ok {
        if let Err(m) = crate::services::idle::load(&app) {
            notice(&app, "err", m);
        }
    }
}

/// The account from the cookies of the store or of the community. The store's own token for its pages; the cookie's
/// token works too if the store doesn't answer.
fn finish(app: &AppHandle, store: Option<&str>, community: Option<&str>) {
    let token = match (store, community) {
        (Some(cookie), _) => steamcenter_steam::web_token(cookie).or_else(|e| {
            log::warn!("no web token from the store ({e}), using the cookie's");
            Token::parse(cookie)
        }),
        (None, Some(cookie)) => Token::parse(cookie),
        (None, None) => return,
    };
    match token.map_err(steam).and_then(|t| account::complete(app, t)) {
        Ok(()) => notice(app, "ok", msg("account.signed_in")),
        Err(m) => notice(app, "err", m),
    }
    app.state::<Shared>().lock().unwrap().signing_in = false;
    notify(app);
}

/// The window shows one's own page of the community (`/my/` goes to `/id/<name>/` or `/profiles/<id>/` only when
/// signed in, otherwise to the sign-in).
fn own_community_page(w: &WebviewWindow) -> bool {
    w.url().is_ok_and(|u| {
        u.host_str() == Some("steamcommunity.com") && (u.path().starts_with("/id/") || u.path().starts_with("/profiles/"))
    })
}

fn yes(b: bool) -> &'static str {
    if b { "yes" } else { "no" }
}

/// A site's `steamLoginSecure` cookie, if it is live (an expired one, left from before, doesn't count).
fn live_cookie(w: &WebviewWindow, site: &str) -> Option<String> {
    let cookies = w.cookies_for_url(Url::parse(site).ok()?).ok()?;
    let value = cookies.iter().find(|c| c.name() == "steamLoginSecure")?.value().to_string();
    let token = Token::parse(&value).ok()?;
    (!token.expires_within(60)).then_some(value)
}

/// Forget the Steam session of the sign-in window (sign-out): its cookies go, the next sign-in asks for the password.
pub fn forget(app: &AppHandle) {
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.close();
    }
    let built = WebviewWindowBuilder::new(app, "steam-forget", WebviewUrl::External("about:blank".parse().expect("valid URL")))
        .visible(false)
        .data_directory(webview_dir())
        .build();
    match built {
        Ok(w) => {
            if let Err(e) = w.clear_all_browsing_data() {
                log::warn!("could not clear the sign-in window's data: {e}");
            }
            let _ = w.close();
        }
        Err(e) => log::warn!("could not clear the sign-in window's data: {e}"),
    }
}
