//! Achievements of a game: their description from the schema the Steam client keeps
//! (`<Steam>\appcache\stats\UserGameStatsSchema_<appid>.bin`, binary KeyValues). The client writes it when a game asks
//! for its stats; which of them the account has comes from the client itself (the app's `--stats` copy).
//!
//! Read strictly: a damaged or cut file is an error, not a half-read list. A protected achievement (one only the
//! game's own servers may set) is marked as such - it is never changed.

use serde::Serialize;

/// Nesting deeper than this is not a schema (a damaged file must not overflow the stack).
const MAX_DEPTH: usize = 32;

/// A KeyValues value.
#[derive(Debug, Clone, PartialEq)]
pub enum Kv {
    Node(Vec<(String, Kv)>),
    Str(String),
    Int(i32),
    Float(f32),
    U64(u64),
    /// Pointer and colour: kept, meaning nothing here.
    Raw(u32),
}

static MISSING: Kv = Kv::Node(Vec::new());

impl Kv {
    /// The child by key, case ignored; the first one if there are several (some schemas repeat keys). A missing one
    /// is an empty node, so lookups can be chained.
    pub fn get(&self, key: &str) -> &Kv {
        match self {
            Kv::Node(children) => children.iter().find(|(k, _)| k.eq_ignore_ascii_case(key)).map_or(&MISSING, |(_, v)| v),
            _ => &MISSING,
        }
    }

    pub fn children(&self) -> &[(String, Kv)] {
        match self {
            Kv::Node(children) => children,
            _ => &[],
        }
    }

    pub fn as_str(&self) -> Option<&str> {
        match self {
            Kv::Str(s) => Some(s),
            _ => None,
        }
    }

    pub fn as_int(&self) -> Option<i64> {
        match self {
            Kv::Str(s) => s.trim().parse().ok(),
            Kv::Int(i) => Some(*i as i64),
            Kv::Float(f) => Some(*f as i64),
            Kv::U64(u) => i64::try_from(*u).ok(),
            Kv::Raw(r) => Some(*r as i64),
            Kv::Node(_) => None,
        }
    }

    pub fn as_bool(&self) -> bool {
        self.as_int().is_some_and(|i| i != 0)
    }
}

/// Binary KeyValues: the root's children, up to the end mark, and nothing after it.
pub fn parse_kv(data: &[u8]) -> Result<Kv, String> {
    let mut pos = 0;
    let root = node(data, &mut pos, 0)?;
    if pos != data.len() {
        return Err(format!("{} bytes after the end", data.len() - pos));
    }
    Ok(root)
}

fn node(data: &[u8], pos: &mut usize, depth: usize) -> Result<Kv, String> {
    if depth > MAX_DEPTH {
        return Err("nested too deep".into());
    }
    let mut children = Vec::new();
    loop {
        let kind = *data.get(*pos).ok_or("cut short")?;
        *pos += 1;
        if kind == 8 {
            return Ok(Kv::Node(children));
        }
        let key = cstr(data, pos)?;
        let value = match kind {
            0 => node(data, pos, depth + 1)?,
            1 => Kv::Str(cstr(data, pos)?),
            2 => Kv::Int(i32::from_le_bytes(take(data, pos)?)),
            3 => Kv::Float(f32::from_le_bytes(take(data, pos)?)),
            4 | 6 => Kv::Raw(u32::from_le_bytes(take(data, pos)?)),
            7 => Kv::U64(u64::from_le_bytes(take(data, pos)?)),
            k => return Err(format!("unknown value type {k} at {}", *pos)),
        };
        children.push((key, value));
    }
}

fn take<const N: usize>(data: &[u8], pos: &mut usize) -> Result<[u8; N], String> {
    let bytes = data.get(*pos..*pos + N).ok_or("cut short")?;
    *pos += N;
    Ok(bytes.try_into().expect("N bytes"))
}

/// A zero-ended UTF-8 string (a broken byte becomes a replacement character, not an error).
fn cstr(data: &[u8], pos: &mut usize) -> Result<String, String> {
    let rest = data.get(*pos..).ok_or("cut short")?;
    let len = rest.iter().position(|&b| b == 0).ok_or("cut short")?;
    *pos += len + 1;
    Ok(String::from_utf8_lossy(&rest[..len]).into_owned())
}

#[derive(Debug, Clone, PartialEq, Serialize)]
pub struct AchievementDef {
    /// The API name (what the game and Steam call it).
    pub id: String,
    pub name: String,
    pub description: String,
    /// Icon file names (see `achievement_icon_url`).
    pub icon: String,
    pub icon_gray: String,
    pub hidden: bool,
    /// Only the game's own servers may set it: never changed here.
    pub protected: bool,
}

/// The achievements of `appid` in its schema, in the schema's order, named in `language` ("russian", "english") or
/// in English when the schema has no such names.
pub fn achievement_defs(schema: &Kv, appid: u32, language: &str) -> Result<Vec<AchievementDef>, String> {
    let stats = schema.get(&appid.to_string()).get("stats");
    if stats.children().is_empty() {
        return Err("the schema has no stats".into());
    }
    let mut defs: Vec<AchievementDef> = Vec::new();
    let mut seen = std::collections::HashSet::new();
    // Achievement blocks are the stats with bits, whatever their type says (schemas write it in two ways, and a
    // new type must not lose the list).
    for (_, stat) in stats.children() {
        for (key, bits) in stat.children() {
            if !key.eq_ignore_ascii_case("bits") {
                continue;
            }
            for (_, bit) in bits.children() {
                let Some(id) = bit.get("name").as_str().map(str::trim).filter(|s| !s.is_empty()) else { continue };
                if !seen.insert(id) {
                    continue;
                }
                let display = bit.get("display");
                let name = localized(display.get("name"), language).filter(|n| !n.starts_with('#')).unwrap_or(id);
                let description = localized(display.get("desc"), language).filter(|d| !d.starts_with('#')).unwrap_or("");
                // Bits 0 and 1 of the permission: set only by the game's servers.
                let permission = bit.get("permission").as_int().unwrap_or(0);
                defs.push(AchievementDef {
                    id: id.to_string(),
                    name: name.to_string(),
                    description: description.to_string(),
                    icon: display.get("icon").as_str().unwrap_or_default().to_string(),
                    icon_gray: display.get("icon_gray").as_str().unwrap_or_default().to_string(),
                    hidden: display.get("hidden").as_bool(),
                    protected: permission & 3 != 0,
                });
            }
        }
    }
    Ok(defs)
}

/// A text in the language, else in English, else the text itself (old schemas have one language).
fn localized<'a>(kv: &'a Kv, language: &str) -> Option<&'a str> {
    let pick = |k: &'a Kv| k.as_str().map(str::trim).filter(|s| !s.is_empty());
    pick(kv.get(language)).or_else(|| pick(kv.get("english"))).or_else(|| pick(kv))
}

/// The picture of an achievement from its icon file name.
pub fn achievement_icon_url(appid: u32, file: &str) -> String {
    if file.is_empty() {
        return String::new();
    }
    format!("https://cdn.steamstatic.com/steamcommunity/public/images/apps/{appid}/{file}")
}

#[cfg(test)]
mod tests {
    use super::*;

    /// Binary KeyValues writer, for the tests.
    enum W<'a> {
        N(&'a str, Vec<W<'a>>),
        S(&'a str, &'a str),
        I(&'a str, i32),
    }

    fn write(items: &[W], out: &mut Vec<u8>) {
        for item in items {
            match item {
                W::N(k, children) => {
                    out.push(0);
                    out.extend(k.as_bytes());
                    out.push(0);
                    write(children, out);
                    out.push(8);
                }
                W::S(k, v) => {
                    out.push(1);
                    out.extend(k.as_bytes());
                    out.push(0);
                    out.extend(v.as_bytes());
                    out.push(0);
                }
                W::I(k, v) => {
                    out.push(2);
                    out.extend(k.as_bytes());
                    out.push(0);
                    out.extend(v.to_le_bytes());
                }
            }
        }
    }

    fn file(items: Vec<W>) -> Vec<u8> {
        let mut out = Vec::new();
        write(&items, &mut out);
        out.push(8);
        out
    }

    fn schema() -> Vec<u8> {
        use W::*;
        file(vec![N("440", vec![
            S("gamename", "Game"),
            N("stats", vec![
                N("1", vec![S("name", "KILLS"), S("type", "INT")]),
                N("2", vec![
                    S("type", "ACHIEVEMENTS"),
                    N("bits", vec![
                        N("0", vec![
                            S("name", "WIN_ONE"),
                            N("display", vec![
                                N("name", vec![S("english", "First win"), S("russian", "Первая победа"), S("token", "#A")]),
                                N("desc", vec![S("english", "Win a game")]),
                                S("hidden", "0"),
                                S("icon", "a.jpg"),
                                S("icon_gray", "a_gray.jpg"),
                            ]),
                        ]),
                        N("1", vec![
                            S("name", "SERVER_ONLY"),
                            I("permission", 2),
                            N("display", vec![N("name", vec![S("english", "#TOKEN_ONLY")]), I("hidden", 1)]),
                        ]),
                        N("2", vec![S("name", "WIN_ONE")]),
                        N("3", vec![S("name", "")]),
                    ]),
                ]),
            ]),
        ])])
    }

    #[test]
    fn schema_achievements_are_read() {
        let kv = parse_kv(&schema()).unwrap();
        let defs = achievement_defs(&kv, 440, "russian").unwrap();
        assert_eq!(defs.len(), 2);
        assert_eq!(defs[0], AchievementDef {
            id: "WIN_ONE".into(),
            name: "Первая победа".into(),
            description: "Win a game".into(),
            icon: "a.jpg".into(),
            icon_gray: "a_gray.jpg".into(),
            hidden: false,
            protected: false,
        });
        // An unresolved token shows the API name; permission bits make it protected.
        assert_eq!((defs[1].name.as_str(), defs[1].hidden, defs[1].protected), ("SERVER_ONLY", true, true));
        assert_eq!(achievement_defs(&kv, 440, "german").unwrap()[0].name, "First win");
        assert!(achievement_defs(&kv, 570, "english").is_err());
    }

    #[test]
    fn damaged_files_are_errors() {
        let good = schema();
        assert!(parse_kv(&good[..good.len() - 1]).is_err());
        assert!(parse_kv(&good[..good.len() / 2]).is_err());
        let mut extra = good.clone();
        extra.push(0);
        assert!(parse_kv(&extra).is_err());
        assert!(parse_kv(&[5, b'k', 0, 8]).is_err());
        assert!(parse_kv(&[]).is_err());
        // Deep nesting is refused, not followed.
        let mut deep = Vec::new();
        for _ in 0..100 {
            deep.extend([0, b'n', 0]);
        }
        assert!(parse_kv(&deep).is_err());
    }

    #[test]
    fn repeated_keys_take_the_first() {
        use W::*;
        let kv = parse_kv(&file(vec![S("a", "1"), S("A", "2")])).unwrap();
        assert_eq!(kv.get("a").as_str(), Some("1"));
        assert_eq!(kv.get("missing").get("deeper").as_str(), None);
    }
}
