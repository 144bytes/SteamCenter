//! Trading cards: which games still have card drops, read from the account's badges page in the Steam Community (no
//! Web API method tells it), and whether a game uses Valve Anti-Cheat (from the store's app details).
//!
//! The badges page is read by the app inside a Steam Community window (it has the community's own sign-in, which the
//! API token isn't), in English, so the numbers are always written the same way. Here its rows become games.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::{agent, answer, Result};

/// Badge rows that are not games: the Steam Controller and the Summer sale badges.
const NOT_GAMES: [u32; 2] = [368020, 335590];
/// The store's category "Valve Anti-Cheat enabled".
const VAC_CATEGORY: u64 = 8;

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct CardGame {
    pub appid: u32,
    pub name: String,
    /// Card drops left.
    pub cards: u32,
    /// Hours on record.
    pub hours: f64,
}

/// One row of the badges page, as its text: the link to the game's cards, the badge's title, the drops line
/// ("3 card drops remaining") and the play time ("1,234.5 hrs on record").
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(default)]
pub struct BadgeRow {
    pub href: String,
    pub title: String,
    pub progress: String,
    pub playtime: String,
}

/// The games with card drops left among the rows (foil badges and non-game badges are left out, each game once).
pub fn card_games(rows: &[BadgeRow]) -> Vec<CardGame> {
    let mut seen = std::collections::HashSet::new();
    rows.iter().filter_map(card_game).filter(|g| g.cards > 0 && seen.insert(g.appid)).collect()
}

fn card_game(row: &BadgeRow) -> Option<CardGame> {
    if row.href.contains("border=1") {
        return None;
    }
    let appid: u32 = between(&row.href, "/gamecards/", "/")?.parse().ok()?;
    if NOT_GAMES.contains(&appid) {
        return None;
    }
    let name = row.title.replace('\u{a0}', " ").trim().to_string();
    let cards = first_number(&row.progress).unwrap_or(0.0) as u32;
    let hours = first_number(&row.playtime).unwrap_or(0.0);
    Some(CardGame { appid, name, cards, hours })
}

/// Whether the game uses Valve Anti-Cheat, by the store's public app details (one game per request).
/// A game the store doesn't describe counts as without it.
pub fn has_vac(appid: u32) -> Result<bool> {
    let r = agent()
        .get("https://store.steampowered.com/api/appdetails")
        .query("appids", &appid.to_string())
        .query("filters", "categories")
        .call();
    let v = answer("store/appdetails", r)?;
    let categories = v.pointer(&format!("/{appid}/data/categories")).and_then(Value::as_array);
    Ok(categories.is_some_and(|c| c.iter().any(|x| x.get("id").and_then(Value::as_u64) == Some(VAC_CATEGORY))))
}

/// The text between `start` and the next `end` after it.
fn between<'a>(s: &'a str, start: &str, end: &str) -> Option<&'a str> {
    let from = s.find(start)? + start.len();
    let to = s[from..].find(end)? + from;
    Some(&s[from..to])
}

/// The first number in English writing ("1,234.5 hrs on record", "3 card drops remaining").
fn first_number(s: &str) -> Option<f64> {
    let start = s.find(|c: char| c.is_ascii_digit())?;
    let digits: String = s[start..].chars().take_while(|c| c.is_ascii_digit() || *c == '.' || *c == ',').filter(|c| *c != ',').collect();
    digits.trim_end_matches('.').parse().ok()
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(href: &str, title: &str, progress: &str, playtime: &str) -> BadgeRow {
        BadgeRow { href: href.into(), title: title.into(), progress: progress.into(), playtime: playtime.into() }
    }

    #[test]
    fn badge_rows_become_games() {
        let rows = [
            row("https://steamcommunity.com/id/me/gamecards/570/", "Dota 2 & Co\u{a0}", "3 card drops remaining", "\u{a0} 1,234.5 hrs on record "),
            row("https://steamcommunity.com/id/me/gamecards/730/", "Counter-Strike 2", "No card drops remaining", ""),
            row("https://steamcommunity.com/id/me/gamecards/440/?border=1", "Foil", "1 card drop remaining", ""),
            row("https://steamcommunity.com/id/me/gamecards/368020/", "Steam Controller", "1 card drop remaining", ""),
            row("https://steamcommunity.com/id/me/gamecards/570/", "Dota 2 & Co", "3 card drops remaining", ""),
            row("", "Not a game", "", ""),
        ];
        assert_eq!(card_games(&rows), vec![CardGame { appid: 570, name: "Dota 2 & Co".into(), cards: 3, hours: 1234.5 }]);
    }

    #[test]
    fn rows_come_from_json() {
        let rows: Vec<BadgeRow> = serde_json::from_str(r#"[{"href":"/gamecards/10/","title":"X","progress":"2 card drops remaining"}]"#).unwrap();
        assert_eq!(card_games(&rows)[0].cards, 2);
    }

    #[test]
    fn numbers_in_english() {
        assert_eq!(first_number(" 0.4 hrs on record"), Some(0.4));
        assert_eq!(first_number("12 card drops remaining"), Some(12.0));
        assert_eq!(first_number("No card drops remaining"), None);
    }
}
