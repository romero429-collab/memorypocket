//! C ABI used by the WASM build. Host tests call [`crate::dispatch`] directly.
//!
//! The phone writes the request into scratch input, then copies the framed
//! response out before the next call. Frame layout: little-endian u32 byte
//! length, then UTF-8 JSON.

#![cfg(target_arch = "wasm32")]

use std::sync::Mutex;

use crate::dispatch;

struct Scratch {
    input: Vec<u8>,
    output: Vec<u8>,
}

fn scratch() -> std::sync::MutexGuard<'static, Scratch> {
    static SCRATCH: Mutex<Scratch> = Mutex::new(Scratch {
        input: Vec::new(),
        output: Vec::new(),
    });
    SCRATCH.lock().unwrap_or_else(|err| err.into_inner())
}

/// Resize the input buffer and return its pointer. The caller writes `len` bytes.
#[no_mangle]
pub extern "C" fn mp_begin(len: u32) -> *mut u8 {
    let mut scratch = scratch();
    scratch.input.clear();
    scratch.input.resize(len as usize, 0);
    scratch.input.as_mut_ptr()
}

/// Run [`dispatch`] on the input buffer. The returned pointer is valid until
/// the next `mp_begin` or `mp_dispatch` call.
#[no_mangle]
pub extern "C" fn mp_dispatch(len: u32) -> *const u8 {
    let mut scratch = scratch();
    let n = (len as usize).min(scratch.input.len());
    let input = std::str::from_utf8(&scratch.input[..n]).unwrap_or("");
    let output = dispatch(input);
    scratch.output.clear();
    let size = u32::try_from(output.len()).unwrap_or(u32::MAX);
    scratch.output.extend_from_slice(&size.to_le_bytes());
    scratch.output.extend_from_slice(output.as_bytes());
    scratch.output.as_ptr()
}
