//! How this app's own errors become messages for the window (re-exported by the shared error.rs).

use steamcenter_steam::SteamError;
use crate::error::{Msg, msg, msg_detail};

/// A failed Steam request; the full reason goes to the log.
pub fn steam(e: SteamError) -> Msg {
    log::warn!("steam request failed: {e}");
    match e {
        SteamError::Unauthorized => msg("err.session_expired"),
        SteamError::RateLimited => msg("err.rate_limited"),
        SteamError::Refused { .. } => msg_detail("err.steam_refused", e),
        SteamError::Network(_) => msg("err.network"),
        SteamError::BadAnswer(_) => msg("err.bad_answer"),
        SteamError::BadToken => msg("err.bad_token"),
    }
}
