//! What the window gets: the shapes of the data crossing the IPC boundary.

use serde::Serialize;
use steamcenter_steam::{ItemSlot, PlayerSummary, RecentGame, Theme};

#[derive(Serialize)]
pub struct AccountView {
    pub steamid: String,
    pub name: String,
    pub avatar: String,
    /// When the sign-in expires (unix time); 0 - it has to be renewed.
    pub expires: u64,
}

#[derive(Serialize)]
pub struct GameView {
    pub appid: u32,
    pub name: String,
    pub icon: String,
    /// Minutes.
    pub playtime: u64,
    pub last_played: u64,
    pub private: bool,
    /// A game, not a tool or an add-on: Steam or its store knows it by name. Dedicated servers, SDKs, editors and
    /// other tools in the library have no name anywhere (they show as "App <id>"); DLC of private games the store
    /// names, but its type there is not a game.
    pub game: bool,
    /// The game has community stats (achievements among them).
    pub stats: bool,
    /// How many achievements the game has; only on the Achievements page's list.
    #[serde(skip_serializing_if = "Option::is_none")]
    pub achievements: Option<u32>,
}

#[derive(Serialize)]
pub struct ProfileView {
    pub summary: PlayerSummary,
    pub level: u32,
    pub recent: Vec<RecentGame>,
}

#[derive(Serialize)]
pub struct AppearanceView {
    pub slots: Vec<ItemSlot>,
    pub themes: Vec<Theme>,
    pub theme: String,
}

#[derive(Serialize)]
pub struct WishView {
    pub appid: u32,
    pub name: String,
    pub image: String,
    pub added: u64,
    pub priority: u64,
}
