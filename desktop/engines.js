// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

/**
 * Signal, Messenger and Session in Erevos+ on a computer: the phone's own engines (messenger/ at the
 * top of the repository), built for the computer as C libraries (Signal's Rust engine,
 * messenger/signal/src/desktop.rs; Messenger's Go engine, messenger/desktop/main.go) and loaded
 * with koffi, and Session's, the phone's Session.kt in JavaScript over Session's own library
 * (session/, messenger/session-desktop), for the page (app/modules/erevos-messenger/index.web.ts)
 * through main.js's /__engines.
 * The same ops and events as on the phone (messenger/docs/api.md), each engine in a folder of its
 * own under <userData>/engines.
 *
 * Signal's database is SQLCipher with a random key made once here and kept sealed with the
 * system's keyring (`seal`, as main.js keeps the app's secrets), as the phone keeps it sealed by
 * the Android Keystore (messenger/android Signal.kt). Never made anew over a kept one: that would
 * lose the whole Signal database. Each engine also keeps everything else it writes encrypted with a
 * key of its own made the same way (storeKey): Messenger's sign-in and key store, and the pictures
 * and files of chats, which the shell opens to show them (sealed.js), as the owner chose.
 *
 * Each engine's events wait until the page asks for them (`eventsAfter`, waiting a while), named
 * by the engine that sent them.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

const KEEP_EVENTS = 20_000;
const EVENTS_WAIT = 25_000;
const PUMP_WAIT_MS = 30_000;

// The app keeps 64-bit keys as text (JavaScript's numbers do not hold them); the engines read these
// fields as numbers (Go's and Rust's JSON do not take text there), as the phone's module gives them.
const NUMBER_FIELDS = new Set(['thread', 'person', 'poll', 'option']);
const NUMBER_LISTS = new Set(['to', 'people', 'selected']);
const WHOLE = /^-?\d{1,19}$/;

/**
 * The page's arguments with those fields as JSON numbers, written as they came, never rounded; as
 * the phone's module (ErevosMessengerModule.kt numbers, personId; Signal.kt call): Messenger's
 * startChat takes the person's `id` as a number, Signal reads `id` as text.
 */
function numbered(args, service = '', op = '') {
  const o = JSON.parse(args || '{}');
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('Not arguments');
  const number = (v) => (typeof v === 'string' && WHOLE.test(v) ? v : JSON.stringify(v));
  const parts = Object.entries(o).map(([name, v]) => {
    let text;
    if (name === 'id' && service === 'messenger' && op === 'startChat') text = number(v);
    else if (name === 'id' && service === 'signal' && typeof v === 'number') text = JSON.stringify(String(v));
    else if (NUMBER_FIELDS.has(name)) text = number(v);
    else if (NUMBER_LISTS.has(name) && Array.isArray(v)) text = `[${v.map(number).join(',')}]`;
    else text = JSON.stringify(v);
    return `${JSON.stringify(name)}:${text}`;
  });
  return `{${parts.join(',')}}`;
}

// Arguments that name a file of the computer, which an engine reads (sendMedia's path and thumb)
// or writes (Messenger's fetch): app/checks/desktop-engines.check.ts reads the engines' sources so
// that none is left out.
const FILE_ARGS = new Set(['path', 'thumb', 'dir', 'folder', 'file', 'out', 'to_path']);

/**
 * Why the page's request may not go to the engine ('' when it may): a file it names, at any depth,
 * lies only where the shell wrote it to send (<root>/out) or where a fetched one goes
 * (<root>/cache), never anywhere else on the computer. An empty one names none.
 */
function refusedArgs(args, root) {
  let o;
  try {
    o = JSON.parse(args || '{}');
  } catch {
    return 'Not arguments';
  }
  if (!o || typeof o !== 'object' || Array.isArray(o)) return 'Not arguments';
  const allowed = [path.resolve(root, 'out'), path.resolve(root, 'cache')];
  const look = (v, depth) => {
    if (depth > 32) return 'Too deep';
    if (!v || typeof v !== 'object') return '';
    for (const [name, inner] of Object.entries(v)) {
      if (FILE_ARGS.has(name) && !Array.isArray(v)) {
        if (inner === '' || inner === null || inner === undefined) continue;
        if (typeof inner !== 'string') return `${name} is not a path`;
        if (!allowed.includes(path.dirname(path.resolve(inner)))) return `${name} is not where the engines may read or write`;
      } else {
        const why = look(inner, depth + 1);
        if (why) return why;
      }
    }
    return '';
  };
  return look(o, 0);
}

// The folders of an engine's own whose files the page shows (its media), under <root>; and the shell's.
const SHOWN = [['signal', 'media'], ['signal', 'kept', 'media'], ['messenger', 'media'], ['session', 'media'], ['out'], ['cache']];

/** An engine's C library, with its four functions, through koffi; Session's engine, over its library. */
function loadEngine(library, prefix) {
  if (prefix === 'erevos_session') {
    const { SessionEngine } = require('./session/engine');
    return new SessionEngine(library);
  }
  const koffi = require('koffi');
  const lib = koffi.load(library);
  const free = lib.func(`void ${prefix}_free(void *)`);
  // A text the engine made: read, then given back to it to free.
  const owned = koffi.disposable(`${prefix}_text`, 'str', free);
  return {
    init: lib.func(`void ${prefix}_init(const char *, const char *)`),
    call: lib.func(`${prefix}_text ${prefix}_call(const char *, const char *)`),
    next: lib.func(`${prefix}_text ${prefix}_next_event(uint32_t)`),
  };
}

/** A sealed key put on the disk whole before it takes the old one's place: a lost one is a lost database. */
function writeKey(file, sealed) {
  fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
  const fd = fs.openSync(`${file}.new`, 'w', 0o600);
  try {
    fs.writeFileSync(fd, sealed);
    fs.fsyncSync(fd);
  } finally {
    fs.closeSync(fd);
  }
  fs.renameSync(`${file}.new`, file);
}

/** The engines' key files that a start with --plain-secrets kept as they are, by what they say themselves. */
function plainKeys(root) {
  let services = [];
  try {
    services = fs.readdirSync(root);
  } catch {
    // No engine was ever opened here.
  }
  return services
    .flatMap((service) => ['store.key', 'db.key'].map((name) => ({ name: `engine-key:${service}/${name}`, file: path.join(root, service, name) })))
    .filter(({ file }) => {
      try {
        return fs.readFileSync(file).subarray(0, 3).toString('latin1') === 'P1:';
      } catch {
        return false;
      }
    });
}

/**
 * Those keys sealed with the keyring (`keyring`, as the engines are given it), once there is one, as the
 * keystore's values are (secrets.js). Each one is opened again before it takes the old one's place, and
 * goes by itself: a file says how it is sealed, so one that fails opens as before, and the next start
 * tries it again. What went wrong, if anything.
 */
function sealPlainKeys(root, keyring) {
  const wrong = [];
  for (const { name, file } of plainKeys(root)) {
    try {
      const key = keyring.open(fs.readFileSync(file), name);
      const sealed = keyring.seal(key, name);
      if (sealed.subarray(0, 3).toString('latin1') === 'P1:' || !keyring.open(sealed, name).equals(key)) throw new Error('The keyring did not give back what it sealed.');
      writeKey(file, sealed);
    } catch (e) {
      wrong.push(`${name}: ${e?.message ?? e}`);
    }
  }
  return wrong;
}

class Engines {
  /**
   * @param {string} root the engines' folder (<userData>/engines)
   * @param {{ signal?: object, messenger?: object }} engines each engine's functions (loadEngine, or the checks' own)
   * @param {{ seal(bytes: Buffer, name?: string): Buffer, open(bytes: Buffer, name?: string): Buffer }} keyring seals Signal's database key
   */
  constructor(root, engines, keyring) {
    this.root = root;
    this.engines = engines;
    this.keyring = keyring;
    this.started = false;
    /** @type {{ seq: number, service: string, json: string }[]} */
    this.events = [];
    this.seq = 0;
    this.listening = [];
  }

  /** Which services this build has. */
  services() {
    return Object.keys(this.engines).filter((name) => this.engines[name]);
  }

  /**
   * Starts each engine once, in its own folder, with the key it keeps its files encrypted with
   * (storeKey), and listens to it. Throws when a key cannot be had (no keyring): nothing starts.
   */
  open() {
    if (this.started) return;
    fs.mkdirSync(this.root, { recursive: true, mode: 0o700 });
    const keys = {};
    for (const service of this.services()) keys[service] = this.storeKey(service);
    this.keys = keys;
    for (const service of this.services()) {
      const dir = path.join(this.root, service);
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      this.engines[service].init(dir, keys[service].toString('hex'));
      this.pump(service);
    }
    this.started = true;
  }

  /**
   * The key an engine keeps its files encrypted with (its sign-in, its keys, the pictures and files
   * of chats; messenger/core/sealed.go, messenger/signal/src/sealed.rs): made once, kept sealed by
   * the keyring (store.key in its folder), never made anew over a kept one. Throws when it does not open.
   */
  storeKey(service) {
    const file = path.join(this.root, service, 'store.key');
    if (fs.existsSync(file)) {
      let key;
      try {
        key = Buffer.from(this.keyring.open(fs.readFileSync(file), `engine-key:${service}/store.key`).toString('utf8'), 'hex');
      } catch (e) {
        throw new Error(`The key of ${service}'s files does not open (keyring): ${e?.message ?? e}`);
      }
      if (key.length !== 32) throw new Error(`The key of ${service}'s files is not whole`);
      return key;
    }
    const key = crypto.randomBytes(32);
    writeKey(file, this.keyring.seal(Buffer.from(key.toString('hex'), 'utf8'), `engine-key:${service}/store.key`));
    return key;
  }

  /**
   * The key a file the page may show is sealed with (an engine's media, and the cache, which only
   * Messenger's fetch writes); null for what the shell wrote itself to send (out), as it is.
   */
  keyFor(file) {
    const resolved = path.resolve(file);
    const inside = (...parts) => {
      const relative = path.relative(path.join(this.root, ...parts), resolved);
      return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
    };
    if (inside('out')) return null;
    if (inside('cache')) return this.keys?.messenger ?? null;
    const service = path.relative(this.root, resolved).split(path.sep)[0];
    return this.keys?.[service] ?? null;
  }

  // Each engine's events, one at a time, waited for on one of koffi's own threads, never this one.
  pump(service) {
    this.engines[service].next.async(PUMP_WAIT_MS, (error, text) => {
      if (!error && text) this.take(service, text);
      // Stopped (the app quits): nothing more is asked; after a failure, again in a while.
      if (!this.started) return;
      if (error) setTimeout(() => this.pump(service), 1000);
      else setImmediate(() => this.pump(service));
    });
  }

  take(service, json) {
    this.events.push({ seq: ++this.seq, service, json });
    if (this.events.length > KEEP_EVENTS) this.events.splice(0, this.events.length - KEEP_EVENTS);
    const waiting = this.listening;
    this.listening = [];
    for (const wake of waiting) wake();
  }

  /** The events after `after`, waiting a while for some; and the last one's number. */
  async eventsAfter(after) {
    if (after > this.seq) after = 0;
    if (!this.events.some((e) => e.seq > after)) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, EVENTS_WAIT);
        this.listening.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    const out = this.events.filter((e) => e.seq > after);
    this.events = out;
    return { after: out.length ? out[out.length - 1].seq : after, events: out.map(({ service, json }) => ({ service, json })) };
  }

  /** Signal's database key: made once, kept sealed by the keyring (hex). Throws when it does not open. */
  signalKey() {
    const file = path.join(this.root, 'signal', 'db.key');
    if (fs.existsSync(file)) {
      try {
        return this.keyring.open(fs.readFileSync(file), 'engine-key:signal/db.key').toString('utf8');
      } catch (e) {
        throw new Error(`Signal's key does not open (keyring): ${e?.message ?? e}`);
      }
    }
    const hex = crypto.randomBytes(32).toString('hex');
    writeKey(file, this.keyring.seal(Buffer.from(hex, 'utf8'), 'engine-key:signal/db.key'));
    return hex;
  }

  /** One request to a service's engine: its answer as JSON, `{"ok": …}` or `{"error": "…"}`. */
  call(service, op, args) {
    const engine = this.engines[service];
    if (!engine) return Promise.resolve(JSON.stringify({ error: `${service} is not in this app` }));
    if (!this.started) return Promise.resolve(JSON.stringify({ error: 'The engines are not open' }));
    let sent;
    try {
      if (service === 'signal' && op === 'open') {
        // The key is the shell's to open, never the page's to know. As the phone's (Signal.kt open):
        // whether an account is there, and why not when the key does not open.
        try {
          sent = JSON.stringify({ key: this.signalKey() });
        } catch (e) {
          return Promise.resolve(JSON.stringify({ ok: { registered: false, error: e?.message ?? String(e) } }));
        }
      } else {
        const refused = refusedArgs(args, this.root);
        if (refused) return Promise.resolve(JSON.stringify({ error: refused }));
        sent = numbered(args, service, op);
      }
    } catch (e) {
      return Promise.resolve(JSON.stringify({ error: e?.message ?? String(e) }));
    }
    return new Promise((resolve) => {
      engine.call.async(op, sent, (error, answer) => {
        if (error) return resolve(JSON.stringify({ error: String(error?.message ?? error) }));
        if (!answer) return resolve(JSON.stringify({ error: 'no answer' }));
        if (service === 'signal' && op === 'open') {
          let o = {};
          try {
            o = JSON.parse(answer);
          } catch {
            // Said below as not registered.
          }
          return resolve(JSON.stringify({ ok: { registered: o?.ok?.registered === true, error: typeof o?.error === 'string' ? o.error : '' } }));
        }
        resolve(answer);
      });
    });
  }

  /**
   * Whether `file` is one the page may show (main.js /__msgfile): in an engine's media folder, or
   * the shell's out and cache; never its database, its key or its sign-in.
   */
  holds(file) {
    const resolved = path.resolve(file);
    return SHOWN.some((parts) => {
      const relative = path.relative(path.join(this.root, ...parts), resolved);
      return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
    });
  }

  /** Stops listening, as the app quits; the keys are forgotten. */
  quit() {
    this.started = false;
    for (const key of Object.values(this.keys ?? {})) key.fill(0);
    this.keys = {};
  }
}

/**
 * The engines this build has beside it: resources/engines/<library> (or SIGNAL_LIB / MESSENGER_LIB /
 * SESSION_LIB, from the source folder). Session's is its library (session/lib.js), its engine the
 * shell's own (session/engine.js).
 */
function findEngines(resourcesPath) {
  const ext = process.platform === 'win32' ? 'dll' : process.platform === 'darwin' ? 'dylib' : 'so';
  const prefix = process.platform === 'win32' ? '' : 'lib';
  const where = (env, name) => [env, resourcesPath && path.join(resourcesPath, 'engines', `${prefix}${name}.${ext}`)].find((p) => p && fs.existsSync(p));
  const found = {};
  const signal = where(process.env.SIGNAL_LIB, 'erevos_signal');
  const messenger = where(process.env.MESSENGER_LIB, 'erevos_messenger');
  const session = where(process.env.SESSION_LIB, 'erevos_session');
  if (signal) found.signal = signal;
  if (messenger) found.messenger = messenger;
  if (session) found.session = session;
  return found;
}

module.exports = { Engines, FILE_ARGS, findEngines, loadEngine, numbered, plainKeys, refusedArgs, sealPlainKeys };
