// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

/**
 * Session's library on a computer (messenger/session-desktop: libsession-util behind one JSON
 * call), loaded with koffi. `call(op, args)` answers what the library answered, or throws its error;
 * `callAsync` does the same on one of koffi's threads, for what may take a while (a file).
 */

// Loaded once for each file: koffi names its types once.
const loaded = new Map();

function loadSessionLibrary(file) {
  if (loaded.has(file)) return loaded.get(file);
  const koffi = require('koffi');
  const lib = koffi.load(file);
  const free = lib.func('void erevos_session_free(void *)');
  // A text the library made: read, then given back to it to free.
  koffi.disposable('erevos_session_text', 'str', free);
  const raw = lib.func('erevos_session_text erevos_session_call(const char *, const char *)');
  const answer = (text) => {
    const o = JSON.parse(text);
    if (o && typeof o.error === 'string') throw new Error(o.error);
    return o?.ok;
  };
  const library = {
    call: (op, args = {}) => answer(raw(op, JSON.stringify(args))),
    callAsync: (op, args = {}) =>
      new Promise((resolve, reject) => {
        raw.async(op, JSON.stringify(args), (error, text) => {
          if (error) return reject(error);
          try {
            resolve(answer(text));
          } catch (e) {
            reject(e);
          }
        });
      }),
  };
  loaded.set(file, library);
  return library;
}

module.exports = { loadSessionLibrary };
