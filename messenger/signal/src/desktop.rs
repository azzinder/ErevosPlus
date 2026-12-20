// SPDX-FileCopyrightText: 2026 azzinder
//
// SPDX-License-Identifier: AGPL-3.0-or-later

//! The computer's side: Erevos+'s desktop shell (desktop/engines.js) loads this library and calls
//! it through C, as the phone's app does through JNI (android.rs). The same engine, the same ops.
//!
//! ```c
//! void  erevos_signal_init(const char *dir, const char *key);  // key: 64 hex digits
//! char *erevos_signal_call(const char *op, const char *args);  // blocks until it answers
//! char *erevos_signal_next_event(uint32_t wait_ms);           // NULL when none came meanwhile
//! void  erevos_signal_free(char *text);
//! ```
//!
//! Events wait in a queue until the shell asks for them, at most [`KEEP`] of them: a shell that
//! stopped asking (a reload) does not let them grow without end.

use std::collections::VecDeque;
use std::ffi::{c_char, CStr, CString};
use std::path::PathBuf;
use std::sync::{Arc, Condvar, Mutex, OnceLock};
use std::time::Duration;

use crate::engine::Engine;
use crate::Listener;

const KEEP: usize = 20_000;

static ENGINE: OnceLock<Engine> = OnceLock::new();
static EVENTS: OnceLock<Arc<Queue>> = OnceLock::new();

#[derive(Default)]
struct Queue {
    events: Mutex<VecDeque<String>>,
    came: Condvar,
}

struct QueueListener(Arc<Queue>);

impl Listener for QueueListener {
    fn on_event(&self, json: String) {
        let mut events = self.0.events.lock().unwrap_or_else(|e| e.into_inner());
        if events.len() >= KEEP {
            events.pop_front();
        }
        events.push_back(json);
        self.0.came.notify_all();
    }
}

fn text(s: *const c_char) -> String {
    if s.is_null() {
        return String::new();
    }
    // SAFETY: the shell passes a NUL-terminated UTF-8 string that lives for the call.
    unsafe { CStr::from_ptr(s) }.to_string_lossy().into_owned()
}

fn out(s: String) -> *mut c_char {
    CString::new(s.replace('\0', "")).map(CString::into_raw).unwrap_or(std::ptr::null_mut())
}

/// Starts the engine once, its database and media in `dir`; later calls keep the first one. With
/// `key` (64 hex digits, sealed by the shell with the computer's keyring) the files it keeps
/// beside its database are encrypted (sealed.rs); without a valid one it does not start.
#[no_mangle]
pub extern "C" fn erevos_signal_init(dir: *const c_char, key: *const c_char) {
    if ENGINE.get().is_some() {
        return;
    }
    let Some(key) = store_key(&text(key)) else { return };
    if !crate::sealed::set_store_key(key) {
        return;
    }
    let queue = EVENTS.get_or_init(|| Arc::new(Queue::default())).clone();
    let _ = ENGINE.set(Engine::new(PathBuf::from(text(dir)), Arc::new(QueueListener(queue))));
}

fn store_key(hex: &str) -> Option<[u8; 32]> {
    let bytes = hex::decode(hex.trim()).ok()?;
    bytes.try_into().ok()
}

/// One call to the engine: `{"ok": …}` or `{"error": "…"}`. Blocks until it answers, so the shell
/// calls it off its main thread. Freed with [`erevos_signal_free`].
#[no_mangle]
pub extern "C" fn erevos_signal_call(op: *const c_char, args: *const c_char) -> *mut c_char {
    let answer = match ENGINE.get() {
        Some(engine) => engine.call(&text(op), &text(args)),
        None => r#"{"error":"signal engine not started"}"#.to_string(),
    };
    out(answer)
}

/// The next event, waiting up to `wait_ms` for one; NULL when none came. Freed with [`erevos_signal_free`].
#[no_mangle]
pub extern "C" fn erevos_signal_next_event(wait_ms: u32) -> *mut c_char {
    let queue = EVENTS.get_or_init(|| Arc::new(Queue::default())).clone();
    let events = queue.events.lock().unwrap_or_else(|e| e.into_inner());
    let (mut events, _) = queue
        .came
        .wait_timeout_while(events, Duration::from_millis(wait_ms.into()), |e| e.is_empty())
        .unwrap_or_else(|e| e.into_inner());
    match events.pop_front() {
        Some(event) => out(event),
        None => std::ptr::null_mut(),
    }
}

/// Frees a text this library gave.
///
/// # Safety
/// `text` is null or a text this library gave, not freed yet.
#[no_mangle]
pub unsafe extern "C" fn erevos_signal_free(text: *mut c_char) {
    if !text.is_null() {
        // SAFETY: only texts made by `out` come here, each once.
        drop(unsafe { CString::from_raw(text) });
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn events_wait_in_order_and_a_full_queue_drops_the_oldest() {
        let queue = Arc::new(Queue::default());
        let listener = QueueListener(queue.clone());
        for i in 0..(KEEP + 2) {
            listener.on_event(format!("{i}"));
        }
        let events = queue.events.lock().unwrap();
        assert_eq!(events.len(), KEEP);
        assert_eq!(events.front().map(String::as_str), Some("2"));
    }

    #[test]
    fn a_text_given_out_is_freed_and_nul_never_cuts_it() {
        let made = out("a\0b".to_string());
        assert_eq!(text(made), "ab");
        // SAFETY: `made` came from `out` and is freed once; null is allowed.
        unsafe {
            erevos_signal_free(made);
            erevos_signal_free(std::ptr::null_mut());
        }
    }
}
