//! SHARED BACKEND LAYER - the same, byte for byte, in every app of the family (see SHARED.md);
//! what differs between the apps is read from identity.rs.
//!
//! Errors and notices travel as a code from the i18n dictionary plus parameters; the window translates them.
//! The app's own errors become messages in app_error.rs.

use serde::{Deserialize, Serialize};
use serde_json::{Map, Value};

/// It can be read back too: a helper process answers in the same shape.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Msg {
    pub code: String,
    #[serde(default)]
    pub params: Map<String, Value>,
}

pub fn msg(code: &str) -> Msg {
    Msg { code: code.into(), params: Map::new() }
}

pub fn msg_param(code: &str, name: &str, value: impl ToString) -> Msg {
    let mut m = msg(code);
    m.params.insert(name.into(), Value::String(value.to_string()));
    m
}

pub fn msg_detail(code: &str, detail: impl ToString) -> Msg {
    msg_param(code, "detail", detail)
}

/// The detail is a message too: the window translates it.
pub fn msg_with(code: &str, detail: Msg) -> Msg {
    let mut m = msg(code);
    m.params.insert("detail".into(), serde_json::to_value(detail).unwrap_or_default());
    m
}

/// Text shown as is (from Windows, the network).
pub fn raw(text: impl ToString) -> Msg {
    msg_param("raw", "text", text)
}

pub fn storage(e: impl ToString) -> Msg {
    msg_detail("err.storage", e)
}

#[allow(unused_imports)] // an app may have no errors of its own
pub use crate::app_error::*;
