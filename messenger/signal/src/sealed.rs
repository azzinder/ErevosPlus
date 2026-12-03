// SPDX-FileCopyrightText: 2026 azzinder
//
// SPDX-License-Identifier: AGPL-3.0-or-later

//! Files the engine keeps, encrypted on a computer: the desktop shell gives the key
//! ([`set_store_key`], from desktop.rs), and the pictures and files of chats (media/) and the
//! engine's small notes (identities.json, pni-signature.json, settings.json) are written sealed.
//! The database is SQLCipher already. On the phone no key is set and they are written as they
//! are, in the app's private folder.
//!
//! The format is the Messenger engine's (messenger/core/sealed.go) and the shell's
//! (desktop/sealed.js): "EVF1", an 8-byte random nonce prefix, then the content in chunks of
//! 64 KiB, each sealed with ChaCha20-Poly1305; a chunk's nonce is the prefix and its number
//! (big-endian, 4 bytes), its associated data 1 for the last chunk and 0 before. The last chunk
//! is shorter than 64 KiB, maybe empty, so a file cut short or made longer never opens.

use std::path::Path;
use std::sync::OnceLock;

use chacha20poly1305::aead::{Aead, KeyInit, Payload};
use chacha20poly1305::{ChaCha20Poly1305, Nonce};

const MAGIC: &[u8; 4] = b"EVF1";
const CHUNK: usize = 64 * 1024;
const HEAD: usize = 4 + 8;
const TAG: usize = 16;

static STORE_KEY: OnceLock<[u8; 32]> = OnceLock::new();

/// Makes the engine keep its files encrypted with `key`, from then on; set once, before it starts.
pub fn set_store_key(key: [u8; 32]) -> bool {
    STORE_KEY.set(key).is_ok() || STORE_KEY.get() == Some(&key)
}

fn nonce(prefix: &[u8], n: u32) -> Nonce {
    let mut b = [0u8; 12];
    b[..8].copy_from_slice(prefix);
    b[8..].copy_from_slice(&n.to_be_bytes());
    Nonce::from(b)
}

/// `plain` sealed with `key`, in the format above.
pub fn seal(key: &[u8; 32], plain: &[u8]) -> Result<Vec<u8>, String> {
    let cipher = ChaCha20Poly1305::new_from_slice(key).map_err(|e| e.to_string())?;
    let prefix: [u8; 8] = rand::random();
    let mut out = Vec::with_capacity(HEAD + plain.len() + (plain.len() / CHUNK + 1) * TAG);
    out.extend_from_slice(MAGIC);
    out.extend_from_slice(&prefix);
    // Full chunks while more follows; the last one is always shorter than a chunk.
    let full = plain.len() / CHUNK;
    for n in 0..=full {
        let start = n * CHUNK;
        let end = if n == full { plain.len() } else { start + CHUNK };
        let last = n == full;
        let sealed = cipher
            .encrypt(&nonce(&prefix, n as u32), Payload { msg: &plain[start..end], aad: &[last as u8] })
            .map_err(|e| e.to_string())?;
        out.extend_from_slice(&sealed);
    }
    Ok(out)
}

/// A whole sealed file opened with `key`; None when it is not one, or does not open.
pub fn open(key: &[u8; 32], sealed: &[u8]) -> Option<Vec<u8>> {
    if sealed.len() < HEAD + TAG || &sealed[..4] != MAGIC {
        return None;
    }
    let cipher = ChaCha20Poly1305::new_from_slice(key).ok()?;
    let prefix = &sealed[4..HEAD];
    let mut rest = &sealed[HEAD..];
    let mut out = Vec::with_capacity(rest.len());
    let mut n: u32 = 0;
    loop {
        let last = rest.len() < CHUNK + TAG;
        let size = if last { rest.len() } else { CHUNK + TAG };
        let plain = cipher.decrypt(&nonce(prefix, n), Payload { msg: &rest[..size], aad: &[last as u8] }).ok()?;
        out.extend_from_slice(&plain);
        rest = &rest[size..];
        if last {
            return Some(out);
        }
        n = n.checked_add(1)?;
    }
}

/// Writes a file the engine keeps: sealed when a store key is set, beside and then put in place.
pub fn write_kept(path: &Path, data: &[u8]) -> std::io::Result<()> {
    let bytes = match STORE_KEY.get() {
        Some(key) => seal(key, data).map_err(std::io::Error::other)?,
        None => data.to_vec(),
    };
    let mut tmp = path.as_os_str().to_owned();
    tmp.push(".new");
    std::fs::write(&tmp, bytes)?;
    std::fs::rename(&tmp, path)
}

/// Reads a file the engine keeps: opened when a store key is set.
pub fn read_kept(path: &Path) -> Option<Vec<u8>> {
    let bytes = std::fs::read(path).ok()?;
    match STORE_KEY.get() {
        Some(key) => open(key, &bytes),
        None => Some(bytes),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sealed_files_open_whole_and_never_cut_or_lengthened() {
        let key: [u8; 32] = rand::random();
        for size in [0, 1, CHUNK - 1, CHUNK, CHUNK + 1, 3 * CHUNK + 7] {
            let plain: Vec<u8> = (0..size).map(|i| (i * 7 + 3) as u8).collect();
            let sealed = seal(&key, &plain).unwrap();
            assert_eq!(open(&key, &sealed).as_deref(), Some(&plain[..]), "{size}");
            assert!(open(&key, &sealed[..sealed.len() - 1]).is_none(), "{size} cut");
            let mut longer = sealed.clone();
            longer.extend_from_slice(&[0; TAG]);
            assert!(open(&key, &longer).is_none(), "{size} longer");
            if size >= CHUNK {
                assert!(open(&key, &sealed[..HEAD + CHUNK + TAG]).is_none(), "{size} cut at a chunk");
            }
            assert!(open(&[0; 32], &sealed).is_none(), "{size} another key");
        }
    }

    #[test]
    fn a_file_the_shell_sealed_opens_here() {
        // Made by desktop/sealed.js with the key 7…7, from "a\nb" (the same layout as
        // messenger/core/sealed.go's).
        let sealed = hex::decode("4556463158db8e8175f97c75e3befe63f492c67cb48966da3a7771e43c78c8").unwrap();
        assert_eq!(open(&[7u8; 32], &sealed).as_deref(), Some(&b"a\nb"[..]));
    }
}
