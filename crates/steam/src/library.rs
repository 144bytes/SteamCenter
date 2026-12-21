//! The game library: owned games, the games marked private ("Mark as private" in the Steam client), and what the
//! store says about apps (names, whether free).

use std::collections::{BTreeSet, HashMap};
use std::time::Duration;

use serde::Serialize;
use serde_json::{json, Value};

use crate::{batches, list, num, text, Client, Result};

/// Apps per ToggleAppPrivacy / GetItems request.
const BATCH: usize = 100;
/// A pause between write requests: Steam limits how fast an account may change things.
pub(crate) const PAUSE: Duration = Duration::from_millis(300);

#[derive(Debug, Clone, Serialize)]
pub struct OwnedGame {
    pub appid: u32,
    pub name: String,
    /// Minutes.
    pub playtime: u64,
    /// Unix time; 0 - never.
    pub last_played: u64,
    /// Icon hash, see `icon_url`.
    pub icon: String,
    /// The game has community stats (achievements among them).
    pub stats: bool,
}

impl OwnedGame {
    fn from(v: &Value) -> Option<Self> {
        Some(Self {
            appid: u32::try_from(num(v.get("appid")?)).ok().filter(|&a| a != 0)?,
            name: v.get("name").and_then(Value::as_str).unwrap_or_default().to_string(),
            playtime: v.get("playtime_forever").map_or(0, num),
            last_played: v.get("rtime_last_played").map_or(0, num),
            icon: v.get("img_icon_url").map(text).unwrap_or_default(),
            stats: v.get("has_community_visible_stats").and_then(Value::as_bool).unwrap_or(false),
        })
    }
}

/// Where Steam keeps the icons of apps and achievements. The old media.steampowered.com lacks icons that were
/// changed lately (Garry's Mod, PAYDAY 2).
pub(crate) const COMMUNITY_IMAGES: &str = "https://shared.akamai.steamstatic.com/community_assets/images/apps";

/// The small square icon of an app (from its icon hash).
pub fn icon_url(appid: u32, hash: &str) -> String {
    if hash.is_empty() {
        return String::new();
    }
    format!("{COMMUNITY_IMAGES}/{appid}/{hash}.jpg")
}

/// The answer of GetTopAchievementsForGames: appid and its total (no total - none).
fn achievement_totals(r: &Value) -> Vec<(u32, u32)> {
    list(r, "games")
        .iter()
        .filter_map(|g| {
            let appid = u32::try_from(num(g.get("appid")?)).ok().filter(|&a| a != 0)?;
            Some((appid, g.get("total_achievements").map_or(0, num) as u32))
        })
        .collect()
}

fn appids(v: &Value) -> BTreeSet<u32> {
    v.as_array().map(|a| a.iter().filter_map(|x| u32::try_from(num(x)).ok()).filter(|&a| a != 0).collect()).unwrap_or_default()
}

impl Client {
    pub fn owned_games(&self) -> Result<Vec<OwnedGame>> {
        let r = self.get(
            "IPlayerService/GetOwnedGames/v1",
            &[
                ("steamid", self.steamid()),
                ("include_appinfo", "true"),
                ("include_played_free_games", "true"),
                ("skip_unvetted_apps", "false"),
                ("language", &self.language),
            ],
        )?;
        Ok(list(&r, "games").iter().filter_map(OwnedGame::from).collect())
    }

    pub fn private_apps(&self) -> Result<BTreeSet<u32>> {
        let r = self.get("IAccountPrivateAppsService/GetPrivateAppList/v1", &[])?;
        Ok(appids(r.pointer("/private_apps/appids").unwrap_or(&Value::Null)))
    }

    /// Mark the apps private (`private`) or not, in batches. `progress(done, total)` after each batch.
    pub fn set_private(&self, apps: &[u32], private: bool, mut progress: impl FnMut(usize, usize)) -> Result<()> {
        let mut done = 0;
        for chunk in apps.chunks(BATCH) {
            if done > 0 {
                std::thread::sleep(PAUSE);
            }
            let mut params = vec![("private".to_string(), private.to_string())];
            params.extend(chunk.iter().enumerate().map(|(i, id)| (format!("appids[{i}]"), id.to_string())));
            self.post("IAccountPrivateAppsService/ToggleAppPrivacy/v1", &params)?;
            done += chunk.len();
            progress(done, apps.len());
        }
        Ok(())
    }

    /// What the store says about apps: name, whether free, the capsule picture. Apps the store doesn't know (removed from sale) are left out.
    pub fn store_items(&self, apps: &[u32]) -> Result<HashMap<u32, StoreInfo>> {
        let parts = batches(apps, BATCH, |chunk| {
            let input = json!({
                "ids": chunk.iter().map(|a| json!({ "appid": a })).collect::<Vec<_>>(),
                "context": { "language": self.language, "country_code": "US" },
                // the assets give the capsule picture: newer apps keep it under a hashed path only
                "data_request": { "include_assets": true },
            });
            let r = self.get("IStoreBrowseService/GetItems/v1", &[("input_json", &input.to_string())])?;
            Ok(parse_items(&r).collect::<Vec<_>>())
        })?;
        Ok(parts.into_iter().flatten().collect())
    }

    /// How many achievements each app has (the games page of the community asks the same). An app Steam leaves
    /// out of the answer is left out here too.
    pub fn achievement_counts(&self, apps: &[u32]) -> Result<HashMap<u32, u32>> {
        let parts = batches(apps, BATCH, |chunk| {
            let mut params: Vec<(String, String)> = vec![
                ("steamid".into(), self.steamid().into()),
                ("language".into(), self.language.clone()),
                ("max_achievements".into(), "1".into()),
            ];
            params.extend(chunk.iter().enumerate().map(|(i, a)| (format!("appids[{i}]"), a.to_string())));
            let params: Vec<(&str, &str)> = params.iter().map(|(k, v)| (k.as_str(), v.as_str())).collect();
            let r = self.get("IPlayerService/GetTopAchievementsForGames/v1", &params)?;
            Ok(achievement_totals(&r))
        })?;
        Ok(parts.into_iter().flatten().collect())
    }
}

#[derive(Debug, Clone, Default, Serialize)]
pub struct StoreInfo {
    pub name: String,
    pub free: bool,
    /// A game, not an add-on (DLC, soundtrack), demo or tool: the store's type of the app.
    pub game: bool,
    /// The small capsule picture; empty when the store has none.
    pub capsule: String,
}

/// Where the store keeps the pictures of an app (`asset_url_format` of its assets).
const STORE_ASSETS: &str = "https://shared.akamai.steamstatic.com/store_item_assets/";

/// The small capsule from the store's assets: `asset_url_format` with the file put in.
fn capsule(assets: &Value) -> String {
    match (assets.get("asset_url_format").map(text), assets.get("small_capsule").map(text)) {
        (Some(format), Some(file)) if !format.is_empty() && !file.is_empty() => {
            format!("{STORE_ASSETS}{}", format.replace("${FILENAME}", &file))
        }
        _ => String::new(),
    }
}

/// The store's type of a game (EStoreAppType); DLC is 4, a demo 1, software 6, music 11 and so on.
const STORE_TYPE_GAME: u64 = 0;

fn parse_items(r: &Value) -> impl Iterator<Item = (u32, StoreInfo)> + '_ {
    list(r, "store_items").iter().filter_map(|x| {
        let id = u32::try_from(num(x.get("appid").or_else(|| x.get("id"))?)).ok().filter(|&a| a != 0)?;
        Some((
            id,
            StoreInfo {
                name: x.get("name").map(text).unwrap_or_default(),
                free: x.get("is_free").and_then(Value::as_bool).unwrap_or(false),
                game: x.get("type").map_or(STORE_TYPE_GAME, num) == STORE_TYPE_GAME,
                capsule: x.get("assets").map(capsule).unwrap_or_default(),
            },
        ))
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn owned_games_are_read() {
        let v: Value = serde_json::from_str(
            r#"{"game_count":2,"games":[
                {"appid":570,"name":"Dota 2","playtime_forever":1234,"img_icon_url":"abc","rtime_last_played":1700000000},
                {"appid":0,"name":"bad"},
                {"appid":"730"}]}"#,
        )
        .unwrap();
        let games: Vec<OwnedGame> = list(&v, "games").iter().filter_map(OwnedGame::from).collect();
        assert_eq!(games.len(), 2);
        assert_eq!((games[0].appid, games[0].playtime, games[0].last_played), (570, 1234, 1700000000));
        assert_eq!(games[1].name, "");
        assert_eq!(icon_url(570, "abc"), "https://shared.akamai.steamstatic.com/community_assets/images/apps/570/abc.jpg");
        assert_eq!(icon_url(570, ""), "");
    }

    #[test]
    fn private_list_and_names_are_read() {
        let v: Value = serde_json::from_str(r#"{"private_apps":{"appids":[10,"20",0]}}"#).unwrap();
        assert_eq!(appids(v.pointer("/private_apps/appids").unwrap()), BTreeSet::from([10, 20]));
    }

    #[test]
    fn achievement_totals_are_read() {
        let r: Value = serde_json::from_str(
            r#"{"games":[{"appid":440,"total_achievements":520,"achievements":[]},{"appid":"10"},{"appid":0,"total_achievements":3}]}"#,
        )
        .unwrap();
        assert_eq!(achievement_totals(&r), vec![(440, 520), (10, 0)]);
    }

    #[test]
    fn store_items_are_read() {
        let n: Value = serde_json::from_str(
            r#"{"store_items":[
                {"id":10,"appid":10,"name":"Counter-Strike","tagids":[19,1663],"is_free":false,"assets":{"asset_url_format":"steam/apps/10/${FILENAME}?t=1","small_capsule":"ab12/capsule_231x87.jpg"}},
                {"id":20,"appid":20,"name":"Visual Novel","tags":[{"tagid":24904,"weight":900},{"tagid":492}],"content_descriptorids":[3,5],"is_free":true},
                {"id":30,"appid":30,"name":"Shooter","content_descriptorids":[2,5],"type":0},
                {"id":40,"appid":40,"name":"Shooter - Map Pack","type":4,"related_items":{"parent_appid":30}},
                {"id":11,"success":2}]}"#,
        )
        .unwrap();
        let items: HashMap<u32, StoreInfo> = parse_items(&n).collect();
        assert_eq!(items.len(), 5);
        assert_eq!((items[&10].name.as_str(), items[&10].free), ("Counter-Strike", false));
        assert_eq!((items[&20].name.as_str(), items[&20].free), ("Visual Novel", true));
        assert!(!items[&30].free);
        assert!(items[&10].game && items[&30].game && !items[&40].game);
        assert_eq!(items[&11].name, "");
        assert_eq!(items[&10].capsule, "https://shared.akamai.steamstatic.com/store_item_assets/steam/apps/10/ab12/capsule_231x87.jpg?t=1");
        assert_eq!(items[&20].capsule, "");
    }
}
