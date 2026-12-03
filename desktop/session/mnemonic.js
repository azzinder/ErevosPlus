// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

/**
 * The recovery words, as the phone's (messenger/android SessionKeys.kt Mnemonic): Session's 13 words
 * from its English list of 1626, the same codec as the Session apps, so the words move an account
 * between them, the phone and the computer.
 */

const fs = require('node:fs');
const path = require('node:path');

const PREFIX = 3;
let words = null;

function list() {
  if (!words) {
    words = fs
      .readFileSync(path.join(__dirname, 'english.txt'), 'utf8')
      .trim()
      .split(',')
      .map((w) => w.trim());
  }
  return words;
}

let table = null;
function crc32(bytes) {
  if (!table) {
    table = new Uint32Array(256);
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      table[n] = c >>> 0;
    }
  }
  let crc = 0xffffffff;
  for (const b of bytes) crc = table[(crc ^ b) & 0xff] ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
}

const swap = (x) => x.slice(6, 8) + x.slice(4, 6) + x.slice(2, 4) + x.slice(0, 2);

function checksumIndex(x) {
  const crc = crc32(Buffer.from(x.map((w) => w.slice(0, PREFIX)).join(''), 'utf8'));
  return crc % x.length;
}

/** The 13 words of a 16-byte seed. */
function encode(seed) {
  const all = list();
  const n = all.length;
  const hex = Buffer.from(seed).toString('hex');
  const out = [];
  for (let i = 0; i + 8 <= hex.length; i += 8) {
    const x = Number.parseInt(swap(hex.slice(i, i + 8)), 16);
    const w1 = x % n;
    const w2 = (Math.floor(x / n) + w1) % n;
    const w3 = (Math.floor(Math.floor(x / n) / n) + w2) % n;
    out.push(all[w1], all[w2], all[w3]);
  }
  return [...out, out[checksumIndex(out)]].join(' ');
}

/** The seed of the words (16 bytes), or null when they are not right. */
function decode(phrase) {
  const given = String(phrase)
    .toLowerCase()
    .replace(/[^\p{L}]+/gu, ' ')
    .trim()
    .split(' ')
    .filter((w) => w.length > 0);
  if (given.length !== 13) return null;
  const short = list().map((w) => w.slice(0, PREFIX));
  const idx = [];
  for (const w of given) {
    if (w.length < PREFIX) return null;
    const i = short.indexOf(w.slice(0, PREFIX));
    if (i < 0) return null;
    idx.push(i);
  }
  const body = given.slice(0, -1);
  if (body[checksumIndex(body)].slice(0, PREFIX) !== given[12].slice(0, PREFIX)) return null;
  const n = short.length;
  let hex = '';
  for (let i = 0; i < 12; i += 3) {
    const [w1, w2, w3] = idx.slice(i, i + 3);
    const x = w1 + n * ((n - w1 + w2) % n) + n * n * ((n - w2 + w3) % n);
    if (x % n !== w1) return null;
    const s = `0000000${x.toString(16)}`;
    hex += swap(s.slice(s.length - 8));
  }
  const seed = Buffer.from(hex, 'hex');
  return seed.length === 16 ? seed : null;
}

module.exports = { decode, encode };
