//! SHARED BACKEND LAYER - the same, byte for byte, in every app of the family (see SHARED.md);
//! what differs between the apps is read from identity.rs.
//!
//! Secrets on disk, encrypted with DPAPI: only this Windows user on this computer can open them.

use base64::Engine;
use serde::{Deserialize, Serialize};

/// In JSON - base64; `Debug` does not print the content, so it can't reach the log.
#[derive(Clone, Default, Serialize, Deserialize, PartialEq)]
#[serde(transparent)]
pub struct Sealed(String);

impl std::fmt::Debug for Sealed {
    fn fmt(&self, f: &mut std::fmt::Formatter<'_>) -> std::fmt::Result {
        f.write_str(if self.0.is_empty() { "Sealed(empty)" } else { "Sealed(***)" })
    }
}

impl Sealed {
    pub fn seal(plain: &str) -> Result<Self, String> {
        if plain.is_empty() {
            return Ok(Self::default());
        }
        let blob = dpapi::protect(plain.as_bytes())?;
        Ok(Self(base64::engine::general_purpose::STANDARD.encode(blob)))
    }

    pub fn open(&self) -> Result<String, String> {
        if self.0.is_empty() {
            return Ok(String::new());
        }
        let blob = base64::engine::general_purpose::STANDARD.decode(&self.0).map_err(|e| e.to_string())?;
        String::from_utf8(dpapi::unprotect(&blob)?).map_err(|e| e.to_string())
    }

    // Not every app asks.
    #[allow(dead_code)]
    pub fn is_empty(&self) -> bool {
        self.0.is_empty()
    }
}

mod dpapi {
    use windows::core::PCWSTR;
    use windows::Win32::Foundation::{LocalFree, HLOCAL};
    use windows::Win32::Security::Cryptography::{
        CryptProtectData, CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    /// Run a DPAPI call on `data` and take its output buffer.
    fn call(data: &[u8], f: impl FnOnce(&CRYPT_INTEGER_BLOB, &mut CRYPT_INTEGER_BLOB) -> windows::core::Result<()>) -> Result<Vec<u8>, String> {
        let inb = CRYPT_INTEGER_BLOB { cbData: data.len() as u32, pbData: data.as_ptr() as *mut u8 };
        let mut out = CRYPT_INTEGER_BLOB::default();
        f(&inb, &mut out).map_err(|e| format!("DPAPI: {e}"))?;
        unsafe {
            let v = std::slice::from_raw_parts(out.pbData, out.cbData as usize).to_vec();
            let _ = LocalFree(HLOCAL(out.pbData as _));
            Ok(v)
        }
    }

    pub fn protect(data: &[u8]) -> Result<Vec<u8>, String> {
        call(data, |i, o| unsafe { CryptProtectData(i, PCWSTR::null(), None, None, None, CRYPTPROTECT_UI_FORBIDDEN, o) })
    }

    pub fn unprotect(data: &[u8]) -> Result<Vec<u8>, String> {
        call(data, |i, o| unsafe { CryptUnprotectData(i, None, None, None, None, CRYPTPROTECT_UI_FORBIDDEN, o) })
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dpapi_roundtrip_and_no_plaintext() {
        let s = Sealed::seal("P@ssw0rd-Geheimnis-ß").unwrap();
        assert_eq!(s.open().unwrap(), "P@ssw0rd-Geheimnis-ß");
        let json = serde_json::to_string(&s).unwrap();
        assert!(!json.contains("P@ssw0rd"));
        assert_eq!(format!("{s:?}"), "Sealed(***)");
        assert!(Sealed::seal("").unwrap().is_empty());
    }
}
