//! The badges page (for the cards), read inside a hidden Steam Community window: the page sees the community's own
//! sign-in exactly as a browser tab does (Steam renews an expired one there by itself), which a request of the app's
//! own doesn't. A script in the page reads every badges page and hands the rows back by going to an address that
//! never opens: the window's navigation handler takes them from it (a remote page gets no IPC).

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::mpsc::{self, Sender};
use std::sync::{Arc, Mutex};
use std::time::Duration;

use serde::Deserialize;
use steamcenter_steam::BadgeRow;
use tauri::webview::PageLoadEvent;
use tauri::{AppHandle, Manager, Url, WebviewUrl, WebviewWindowBuilder};

use crate::error::{msg_detail, Msg};
use crate::storage::store::webview_dir;

const LABEL: &str = "steam-badges";
const START: &str = "https://steamcommunity.com/my/badges/?l=english";
const COMMUNITY: &str = "steamcommunity.com";
/// The address the script "goes to" with the answer; it is never opened.
const ANSWER_HOST: &str = "steamcenter.invalid";
/// All the pages (up to 50, half a second apart) and Steam's own redirects.
const LIMIT: Duration = Duration::from_secs(120);

/// Reads the rows of every badges page (only those with drops left, to keep the answer small).
const SCRIPT: &str = r#"(async () => {
  const done = (o) => { location.href = "https://steamcenter.invalid/badges?d=" + encodeURIComponent(JSON.stringify(o)); };
  try {
    if (!window.g_steamID) return done({ signed_out: true });
    const rows = [];
    const text = (el) => (el ? el.textContent : "");
    const read = (doc) => {
      for (const r of doc.querySelectorAll(".badge_row.is_link")) {
        const progress = text(r.querySelector(".progress_info_bold"));
        if (!/\d/.test(progress)) continue;
        const a = r.querySelector(".badge_row_overlay");
        const title = r.querySelector(".badge_title");
        rows.push({
          href: a ? a.getAttribute("href") || "" : "",
          title: title && title.firstChild ? title.firstChild.textContent : "",
          progress,
          playtime: text(r.querySelector(".badge_title_stats_playtime")),
        });
      }
    };
    read(document);
    let last = 1;
    for (const a of document.querySelectorAll("a.pagelink")) {
      const n = parseInt(new URL(a.href, location.href).searchParams.get("p"), 10);
      if (n > last) last = n;
    }
    for (let p = 2; p <= Math.min(last, 50); p++) {
      await new Promise((r) => setTimeout(r, 500));
      const u = new URL(location.href);
      u.searchParams.set("l", "english");
      u.searchParams.set("p", String(p));
      const res = await fetch(u.href, { credentials: "include" });
      if (!res.ok) return done({ error: "page " + p + ": HTTP " + res.status });
      read(new DOMParser().parseFromString(await res.text(), "text/html"));
    }
    done({ rows, pages: last });
  } catch (e) {
    done({ error: String(e) });
  }
})();"#;

pub enum Badges {
    Rows(Vec<BadgeRow>),
    /// The community has no sign-in: Steam sent the page to its sign-in.
    SignedOut,
}

#[derive(Default, Deserialize)]
#[serde(default)]
struct Answer {
    rows: Option<Vec<BadgeRow>>,
    pages: u32,
    signed_out: bool,
    error: Option<String>,
}

type Reply = Arc<Mutex<Option<Sender<Result<Badges, String>>>>>;

/// Only the first answer counts.
fn reply(to: &Reply, r: Result<Badges, String>) {
    if let Some(tx) = to.lock().unwrap().take() {
        let _ = tx.send(r);
    }
}

/// One reading at a time: a second one would take the first one's window away (they share its label).
static READING: Mutex<()> = Mutex::new(());

/// Read the badges. Off the window's thread: it waits for the page.
pub fn read(app: &AppHandle) -> Result<Badges, Msg> {
    let _one = READING.lock().unwrap_or_else(|e| e.into_inner());
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.close();
    }
    let (tx, rx) = mpsc::channel();
    let to: Reply = Arc::new(Mutex::new(Some(tx)));
    let ran = Arc::new(AtomicBool::new(false));
    let on_nav = to.clone();
    let on_load = to.clone();
    let built = WebviewWindowBuilder::new(app, LABEL, WebviewUrl::External(START.parse().expect("valid URL")))
        .visible(false)
        .data_directory(webview_dir())
        .on_navigation(move |url| {
            if url.host_str() != Some(ANSWER_HOST) {
                return true;
            }
            reply(&on_nav, answer(url));
            false
        })
        .on_page_load(move |w, p| {
            if !matches!(p.event(), PageLoadEvent::Finished) || p.url().host_str() != Some(COMMUNITY) {
                return;
            }
            if p.url().path().starts_with("/login") {
                reply(&on_load, Ok(Badges::SignedOut));
            } else if p.url().path().contains("/badges") && !ran.swap(true, Ordering::SeqCst) {
                if let Err(e) = w.eval(SCRIPT) {
                    reply(&on_load, Err(format!("script: {e}")));
                }
            }
        })
        .build();
    if let Err(e) = built {
        return Err(msg_detail("err.badges", e));
    }
    let result = rx.recv_timeout(LIMIT).unwrap_or_else(|_| Err("the badges page did not answer in time".into()));
    if let Some(w) = app.get_webview_window(LABEL) {
        let _ = w.close();
    }
    match result {
        Ok(Badges::SignedOut) => {
            log::info!("badges: the Steam Community is not signed in");
            Ok(Badges::SignedOut)
        }
        Ok(rows) => Ok(rows),
        Err(e) => {
            log::warn!("badges could not be read: {e}");
            Err(msg_detail("err.badges", e))
        }
    }
}

fn answer(url: &Url) -> Result<Badges, String> {
    let data = url.query_pairs().find(|(k, _)| k == "d").map(|(_, v)| v.into_owned()).unwrap_or_default();
    let a: Answer = serde_json::from_str(&data).map_err(|e| format!("answer: {e}"))?;
    if a.signed_out {
        return Ok(Badges::SignedOut);
    }
    if let Some(e) = a.error {
        return Err(e);
    }
    let rows = a.rows.unwrap_or_default();
    log::info!("badges read: {} pages, {} games with drops left", a.pages.max(1), rows.len());
    Ok(Badges::Rows(rows))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn url(json: &str) -> Url {
        let mut u = Url::parse("https://steamcenter.invalid/badges").unwrap();
        u.query_pairs_mut().append_pair("d", json);
        u
    }

    #[test]
    fn answers_are_read() {
        let rows = answer(&url(r#"{"rows":[{"href":"/gamecards/10/","title":"X","progress":"2 card drops remaining","playtime":""}],"pages":3}"#));
        assert!(matches!(rows, Ok(Badges::Rows(r)) if r.len() == 1 && r[0].href == "/gamecards/10/"));
        assert!(matches!(answer(&url(r#"{"signed_out":true}"#)), Ok(Badges::SignedOut)));
        assert_eq!(answer(&url(r#"{"error":"page 2: HTTP 429"}"#)).err().as_deref(), Some("page 2: HTTP 429"));
        assert!(answer(&url("nonsense")).is_err());
    }
}
