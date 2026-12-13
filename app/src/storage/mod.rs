//! What the program keeps on disk, only in `%APPDATA%\SteamCenter\`: account, settings, backups, the log and the
//! sign-in window's browser data.

pub mod logs;
pub mod paths;
pub mod sealed;
pub mod store;
