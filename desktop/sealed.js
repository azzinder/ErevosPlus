// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

/**
 * The files Signal's and Messenger's engines keep encrypted on the computer (their pictures and
 * files of chats, and what Messenger's fetch wrote), opened by the shell to show them to the page
 * (main.js /__msgfile), a piece at a time, as a <video> asks by Range.
 *
 * The format is the engines' own (messenger/core/sealed.go, messenger/signal/src/sealed.rs):
 * "EVF1", an 8-byte random nonce prefix, then the content in chunks of 64 KiB, each sealed with
 * ChaCha20-Poly1305; a chunk's nonce is the prefix and its number (big-endian, 4 bytes), its
 * associated data 1 for the last chunk and 0 before. The last chunk is shorter than 64 KiB, maybe
 * empty, so a file cut short or made longer never opens.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');

const MAGIC = Buffer.from('EVF1');
const CHUNK = 64 * 1024;
const TAG = 16;
const HEAD = 4 + 8;
const SEALED_CHUNK = CHUNK + TAG;

function nonceOf(prefix, n) {
  const nonce = Buffer.alloc(12);
  prefix.copy(nonce, 0);
  nonce.writeUInt32BE(n, 8);
  return nonce;
}

/** `plain` sealed with `key` (32 bytes), in the format above. */
function seal(key, plain) {
  const prefix = crypto.randomBytes(8);
  const parts = [MAGIC, prefix];
  const full = Math.floor(plain.length / CHUNK);
  for (let n = 0; n <= full; n++) {
    const last = n === full;
    const piece = plain.subarray(n * CHUNK, last ? plain.length : (n + 1) * CHUNK);
    const cipher = crypto.createCipheriv('chacha20-poly1305', key, nonceOf(prefix, n), { authTagLength: TAG });
    cipher.setAAD(Buffer.from([last ? 1 : 0]));
    parts.push(cipher.update(piece), cipher.final(), cipher.getAuthTag());
  }
  return Buffer.concat(parts);
}

/** The content's size of a sealed file `size` bytes long; -1 when it cannot be one. */
function plainSize(size) {
  const body = size - HEAD;
  if (body < TAG) return -1;
  const full = Math.floor(body / SEALED_CHUNK);
  const rest = body - full * SEALED_CHUNK;
  if (rest < TAG) return -1;
  return full * CHUNK + rest - TAG;
}

/** Chunk `n` of an open file, opened; throws when it does not open. */
function openChunk(fd, key, prefix, n, size) {
  const at = HEAD + n * SEALED_CHUNK;
  const length = Math.min(SEALED_CHUNK, size - at);
  const last = length < SEALED_CHUNK;
  const sealed = Buffer.alloc(length);
  if (fs.readSync(fd, sealed, 0, length, at) !== length) throw new Error('The file was cut short');
  const decipher = crypto.createDecipheriv('chacha20-poly1305', key, nonceOf(prefix, n), { authTagLength: TAG });
  decipher.setAAD(Buffer.from([last ? 1 : 0]));
  decipher.setAuthTag(sealed.subarray(length - TAG));
  return Buffer.concat([decipher.update(sealed.subarray(0, length - TAG)), decipher.final()]);
}

/**
 * A sealed file opened for reading: its content's `size`, and `read(start, end)`, the content from
 * `start` to `end` (both included) a chunk at a time; null when the file is not sealed.
 */
function openSealed(file, key) {
  const fd = fs.openSync(file, 'r');
  try {
    const size = fs.fstatSync(fd).size;
    const head = Buffer.alloc(HEAD);
    if (size < HEAD + TAG || fs.readSync(fd, head, 0, HEAD, 0) !== HEAD || !head.subarray(0, 4).equals(MAGIC)) {
      fs.closeSync(fd);
      return null;
    }
    const plain = plainSize(size);
    if (plain < 0) {
      fs.closeSync(fd);
      return null;
    }
    const prefix = Buffer.from(head.subarray(4, HEAD));
    // The last chunk is opened at once: a file cut or lengthened is refused before anything is shown.
    openChunk(fd, key, prefix, Math.floor((size - HEAD) / SEALED_CHUNK), size);
    let open = true;
    const close = () => {
      if (open) fs.closeSync(fd);
      open = false;
    };
    async function* read(start, end) {
      try {
        for (let n = Math.floor(start / CHUNK); n * CHUNK <= end; n++) {
          const chunk = openChunk(fd, key, prefix, n, size);
          const from = Math.max(start - n * CHUNK, 0);
          const to = Math.min(end - n * CHUNK + 1, chunk.length);
          if (to > from) yield chunk.subarray(from, to);
        }
      } finally {
        close();
      }
    }
    return { size: plain, read, close };
  } catch (e) {
    try {
      fs.closeSync(fd);
    } catch {
      // Closed already.
    }
    throw e;
  }
}

/** A whole sealed file opened (for the checks and small files). */
function openWhole(key, sealed) {
  if (sealed.length < HEAD + TAG || !sealed.subarray(0, 4).equals(MAGIC)) return null;
  const prefix = sealed.subarray(4, HEAD);
  const out = [];
  let rest = sealed.subarray(HEAD);
  for (let n = 0; ; n++) {
    const last = rest.length < SEALED_CHUNK;
    const length = last ? rest.length : SEALED_CHUNK;
    if (length < TAG) return null;
    const decipher = crypto.createDecipheriv('chacha20-poly1305', key, nonceOf(prefix, n), { authTagLength: TAG });
    decipher.setAAD(Buffer.from([last ? 1 : 0]));
    decipher.setAuthTag(rest.subarray(length - TAG, length));
    try {
      out.push(decipher.update(rest.subarray(0, length - TAG)), decipher.final());
    } catch {
      return null;
    }
    if (last) return Buffer.concat(out);
    rest = rest.subarray(length);
  }
}

module.exports = { CHUNK, openSealed, openWhole, plainSize, seal };
