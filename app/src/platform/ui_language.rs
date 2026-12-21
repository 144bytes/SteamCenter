//! Default to the Windows display language, never the keyboard or region.
use windows::Win32::Globalization::GetUserDefaultUILanguage;

fn from_lang_id(id: u16) -> &'static str {
    // The low ten bits of a Windows LANGID identify the primary language.
    match id & 0x03ff {
        0x19 | 0x22 => "ru", // Russian or Ukrainian
        _ => "en",
    }
}

pub fn system_default() -> &'static str {
    // SAFETY: this API takes no arguments and has no preconditions.
    from_lang_id(unsafe { GetUserDefaultUILanguage() })
}

pub fn deserialize<'de, D: serde::Deserializer<'de>>(input: D) -> Result<String, D::Error> {
    use serde::Deserialize;
    Ok(match Option::<String>::deserialize(input)?.as_deref() {
        Some("ru") => "ru",
        Some("en") => "en",
        _ => system_default(),
    }.into())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn windows_display_languages() {
        for id in [0x0419, 0x0819, 0x0422] {
            assert_eq!(from_lang_id(id), "ru");
        }
        for id in [0, 0x0409, 0x0423, 0x043f, 0x0407, 0x0804] {
            assert_eq!(from_lang_id(id), "en");
        }
    }
}
