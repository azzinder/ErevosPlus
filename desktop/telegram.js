// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

/**
 * Telegram in Erevos+ on a computer: TDLib (Telegram's own library, Boost Software License 1.0)
 * through its JSON interface, as the phone's Tdlib.kt (app/modules/erevos-telegram) does it, for
 * the page (app/modules/erevos-telegram/index.web.ts) through main.js's /__telegram.
 *
 * TDLib is libtdjson (tdjson.dll on Windows), built from source by the release workflow
 * (scripts/build-tdlib-desktop.sh) and shipped beside the app (`resources/tdjson`), loaded with
 * koffi; the Telegram API id and hash are telegram-keys.json, written by the workflow from its
 * secrets and never in the repository. Without either there is no Telegram here (`available`).
 *
 * One client for each space that has a Telegram account, named by its `slot`, hex the app makes from
 * the space's key, so nothing on the computer says which space, hidden or not, a folder belongs to.
 * Each keeps its database and files under <userData>/telegram/<slot>, the database encrypted by
 * TDLib with the 32-byte key the page gives when it opens the space (from the space's own key,
 * never kept here). What it downloads (photos, videos) is not encrypted, so it is deleted as the
 * client closes (the space locks or closes) and before it opens: TDLib downloads it again. TDLib's answers go back to the request that asked (by "@extra"); its updates
 * wait, without those the app has no use for and a file's progress at most twice a second, until
 * the page asks for them (`updates`, waiting a while for some).
 */

const fs = require('node:fs');
const path = require('node:path');

const FILE_PROGRESS_MS = 500;
// The most updates kept for the page: one that stopped asking (a reload) does not let them grow.
const KEEP_UPDATES = 20_000;
const UPDATES_WAIT = 25_000;
/** The most of a slot's sign-in (td.binlog) a backup takes, bytes. */
const MOST_SIGN_IN = 32 * 1024 * 1024;
const SLOT = /^[0-9a-f]{16,64}$/;

/** Updates the app does not use: not worth keeping for the page (Tdlib.kt QUIET). */
const QUIET = new Set([
  'updateAnimationSearchParameters', 'updateDiceEmojis', 'updateAttachmentMenuBots', 'updateWebAppMessageSent',
  'updateDefaultReactionType', 'updateDefaultPaidReactionType', 'updateAvailableMessageEffects', 'updateStoryStealthMode',
  'updateSpeechRecognitionTrial', 'updateAccentColors', 'updateProfileAccentColors', 'updateChatThemes',
  'updateSavedAnimations', 'updateSavedNotificationSounds', 'updateRecentStickers', 'updateFavoriteStickers',
  'updateTrendingStickerSets', 'updateInstalledStickerSets', 'updateActiveEmojiReactions', 'updateAnimatedEmojiMessageClicked',
  'updateSuggestedActions', 'updateContactCloseBirthdays', 'updateFileDownloads', 'updateFileAddedToDownloads',
  'updateFileDownload', 'updateFileRemovedFromDownloads', 'updateStarRevenueStatus', 'updateOwnedStarCount',
  'updateBusinessConnection', 'updateReactionNotificationSettings', 'updateTimeZones', 'updateDefaultBackground',
  'updateAutosaveSettings',
]);

const NOT_OPEN = JSON.stringify({ '@type': 'error', code: 400, message: 'Telegram is not open' });

/** TDLib's JSON interface from its library, with koffi. */
function loadTdjson(library) {
  const koffi = require('koffi');
  const lib = koffi.load(library);
  return {
    create: lib.func('int td_create_client_id()'),
    send: lib.func('void td_send(int, const char *)'),
    receive: lib.func('const char * td_receive(double)'),
    execute: lib.func('const char * td_execute(const char *)'),
  };
}

class Telegram {
  /**
   * @param {string} root the folder of the slots (<userData>/telegram)
   * @param {string} library libtdjson's path
   * @param {{ apiId: number, apiHash: string }} keys
   * @param {string} version the app's version, which Telegram's Active sessions shows
   * @param {object} [td] TDLib's four functions, in place of loading `library` (the checks' own)
   */
  constructor(root, library, keys, version, td) {
    this.root = root;
    this.keys = keys;
    this.version = version || '1';
    this.bySlot = new Map();
    this.byId = new Map();
    this.waiting = new Map();
    this.extra = 1;
    this.lastFileShown = new Map();
    this.wiping = new Set();
    /** @type {{ seq: number, slot: string, update: string }[]} */
    this.updates = [];
    this.seq = 0;
    this.listening = [];
    this.td = td ?? loadTdjson(library);
    // TDLib's own log: errors only, written nowhere.
    try {
      this.td.execute(JSON.stringify({ '@type': 'setLogVerbosityLevel', new_verbosity_level: 1 }));
      this.td.execute(JSON.stringify({ '@type': 'setLogStream', log_stream: { '@type': 'logStreamEmpty' } }));
    } catch {
      // TDLib then logs as it does by itself.
    }
    this.receiving = false;
  }

  // TDLib waits in td_receive on one of koffi's own threads, never this one: one at a time, as a
  // text it gives stays good only until the next call. With no client open, it is not asked.
  listen() {
    if (this.receiving || this.byId.size === 0) return;
    this.receiving = true;
    this.td.receive.async(30.0, (error, text) => {
      this.receiving = false;
      if (!error && text) {
        try {
          this.take(text);
        } catch (e) {
          console.warn('telegram: receive:', e?.message);
        }
      }
      this.listen();
    });
  }

  /** The folder of a slot; only hex is taken, so a slot cannot point anywhere else. */
  dirOf(slot) {
    if (!SLOT.test(slot)) throw new Error('bad slot');
    return path.join(this.root, slot);
  }

  /** The slots with a folder on the computer. */
  slots() {
    try {
      return fs.readdirSync(this.root, { withFileTypes: true }).filter((d) => d.isDirectory() && SLOT.test(d.name)).map((d) => d.name);
    } catch {
      return [];
    }
  }

  /**
   * Opens the space's client, once: it asks for its parameters, and they are given. `proxy`, when not
   * empty, is an addProxy request sent right after them, before TDLib first connects.
   */
  open(slot, key, lang, proxy) {
    if (!(key instanceof Buffer) || key.length !== 32) throw new Error('the key is 32 bytes');
    // A proxy that cannot be read is refused, never let go straight.
    if (proxy) {
      let p = null;
      try {
        p = JSON.parse(proxy);
      } catch {
        // Refused below.
      }
      if (!p || typeof p !== 'object' || p['@type'] !== 'addProxy') throw new Error('not a proxy');
    }
    const old = this.bySlot.get(slot);
    if (old) {
      // Still closing: its database is TDLib's until it has closed, so the new client starts then.
      if (old.closing) {
        old.again?.key.fill(0);
        old.again = { key: Buffer.from(key), lang, proxy };
      }
      return;
    }
    this.create(slot, key, lang, proxy);
  }

  create(slot, key, lang, proxy) {
    // What TDLib downloaded lies unencrypted: none stays from before (one closed without quitting).
    this.dropFiles(slot);
    const client = { slot, id: this.td.create(), dir: this.dirOf(slot), key: Buffer.from(key), lang: lang || 'en', proxy: proxy || '', leaving: false, closing: false, again: null };
    this.bySlot.set(slot, client);
    this.byId.set(client.id, client);
    // A client says nothing until it is asked something.
    this.td.send(client.id, JSON.stringify({ '@type': 'getOption', name: 'version' }));
    this.listen();
  }

  /**
   * Deletes what TDLib downloaded for the slot (its files folder: photos, videos, voice messages),
   * which lies unencrypted, unlike its database. Only while its client is closed.
   */
  dropFiles(slot) {
    try {
      fs.rmSync(path.join(this.dirOf(slot), 'files'), { recursive: true, force: true });
    } catch (e) {
      console.warn('telegram: files:', e?.message);
    }
  }

  /** A request of the slot's client: TDLib's answer, an error object too. */
  send(slot, request) {
    const client = this.bySlot.get(slot);
    if (!client || client.closing) return Promise.resolve(NOT_OPEN);
    const o = JSON.parse(request);
    if (!o || typeof o !== 'object' || Array.isArray(o)) return Promise.resolve(JSON.stringify({ '@type': 'error', code: 400, message: 'Not a request' }));
    if (o['@type'] === 'logOut') {
      client.leaving = true;
      client.closing = true;
    }
    const tag = `e${this.extra++}`;
    o['@extra'] = tag;
    return new Promise((resolve) => {
      this.waiting.set(tag, { client: client.id, resolve });
      this.td.send(client.id, JSON.stringify(o));
    });
  }

  /** How many clients are open and not closing. */
  openSlots() {
    return [...this.bySlot.values()].filter((c) => !c.closing).length;
  }

  /** Closes the slot's client: TDLib then says it is closed, and it is let go of. */
  close(slot) {
    const client = this.bySlot.get(slot);
    if (!client) return;
    // Closed after it was asked to open again: it stays closed.
    client.again?.key.fill(0);
    client.again = null;
    if (client.closing) return;
    client.closing = true;
    this.td.send(client.id, JSON.stringify({ '@type': 'close' }));
  }

  /**
   * Deletes everything of the slot from the computer: its database, files and keys. An open client is
   * destroyed first (TDLib closes it without logging out), and its folder goes once it is closed.
   */
  wipe(slot) {
    const dir = this.dirOf(slot);
    const client = this.bySlot.get(slot);
    if (!client) {
      fs.rmSync(dir, { recursive: true, force: true });
      return;
    }
    this.wiping.add(slot);
    client.again?.key.fill(0);
    client.again = null;
    // Logging out ends in closing by itself: a destroy now would cut it short.
    if (client.closing) return;
    client.closing = true;
    this.td.send(client.id, JSON.stringify({ '@type': 'destroy' }));
  }

  /** The slot's sign-in as TDLib keeps it (db/td.binlog, encrypted with the space's key), base64, or null. */
  signIn(slot) {
    const file = path.join(this.dirOf(slot), 'db', 'td.binlog');
    let size;
    try {
      size = fs.statSync(file).size;
    } catch {
      return null;
    }
    if (size > MOST_SIGN_IN) throw new Error("Telegram's sign-in is too large for a backup");
    return fs.readFileSync(file).toString('base64');
  }

  /**
   * Puts a backup's sign-in in place before the slot's client first opens here: what TDLib kept
   * without one goes. False where the slot has a sign-in already, or its client is open.
   */
  putSignIn(slot, sealed) {
    if (this.bySlot.has(slot)) return false;
    const db = path.join(this.dirOf(slot), 'db');
    const binlog = path.join(db, 'td.binlog');
    if (fs.existsSync(binlog)) return false;
    const bytes = Buffer.from(sealed, 'base64');
    if (bytes.length === 0 || bytes.length > MOST_SIGN_IN) throw new Error('not a sign-in');
    fs.rmSync(db, { recursive: true, force: true });
    fs.mkdirSync(db, { recursive: true });
    const next = path.join(db, 'td.binlog.restore');
    fs.writeFileSync(next, bytes);
    fs.renameSync(next, binlog);
    return true;
  }

  take(text) {
    const o = JSON.parse(text);
    const client = this.byId.get(o['@client_id']);
    if (!client) return;
    const tag = typeof o['@extra'] === 'string' ? o['@extra'] : '';
    if (tag) {
      delete o['@extra'];
      delete o['@client_id'];
      const waiting = this.waiting.get(tag);
      this.waiting.delete(tag);
      waiting?.resolve(JSON.stringify(o));
      return;
    }
    const type = o['@type'];
    if (type === 'updateAuthorizationState') {
      const state = o.authorization_state?.['@type'];
      if (state === 'authorizationStateWaitTdlibParameters') {
        this.td.send(client.id, JSON.stringify(this.parameters(client)));
        // TDLib does what it is asked in order: the proxy is on before it connects at all.
        if (client.proxy) {
          try {
            this.td.send(client.id, JSON.stringify({ ...JSON.parse(client.proxy), '@extra': 'proxy' }));
          } catch (e) {
            console.warn('telegram: proxy:', e?.message);
          }
        }
      } else if (state === 'authorizationStateClosed') {
        this.closed(client);
      }
    }
    if (QUIET.has(type)) return;
    if (type === 'updateFile') {
      const file = o.file;
      const done = file?.local?.is_downloading_completed === true || file?.remote?.is_uploading_completed === true;
      const fileKey = `${client.slot}:${file?.id}`;
      const now = Date.now();
      if (!done && now - (this.lastFileShown.get(fileKey) ?? 0) < FILE_PROGRESS_MS) return;
      if (done) this.lastFileShown.delete(fileKey);
      else this.lastFileShown.set(fileKey, now);
    }
    delete o['@client_id'];
    this.updates.push({ seq: ++this.seq, slot: client.slot, update: JSON.stringify(o) });
    if (this.updates.length > KEEP_UPDATES) this.updates.splice(0, this.updates.length - KEEP_UPDATES);
    const waiting = this.listening;
    this.listening = [];
    for (const wake of waiting) wake();
  }

  // After closing or logging out, the client is done; one asked for while it closed starts now.
  closed(client) {
    if (this.bySlot.get(client.slot) === client) this.bySlot.delete(client.slot);
    this.byId.delete(client.id);
    client.key.fill(0);
    // Requests still waiting on it get no answer from TDLib now: they are told it is not open.
    for (const [tag, waiting] of this.waiting) {
      if (waiting.client !== client.id) continue;
      this.waiting.delete(tag);
      waiting.resolve(NOT_OPEN);
    }
    if (this.wiping.delete(client.slot)) fs.rmSync(client.dir, { recursive: true, force: true });
    // Its downloads go with it: they lie unencrypted, and TDLib downloads them again when asked.
    else this.dropFiles(client.slot);
    const again = client.again;
    if (!again) return;
    client.again = null;
    try {
      this.create(client.slot, again.key, again.lang, again.proxy);
    } catch (e) {
      console.warn('telegram: open again:', e?.message);
    }
    again.key.fill(0);
  }

  /** The updates after `after`, by slot, waiting a while for some; and the last one's number. */
  async updatesAfter(after) {
    // A number from before the shell started again: all that is here.
    if (after > this.seq) after = 0;
    if (!this.updates.some((u) => u.seq > after)) {
      await new Promise((resolve) => {
        const timer = setTimeout(resolve, UPDATES_WAIT);
        this.listening.push(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    }
    const batches = new Map();
    let last = after;
    for (const u of this.updates) {
      if (u.seq <= after) continue;
      if (!batches.has(u.slot)) batches.set(u.slot, []);
      batches.get(u.slot).push(u.update);
      last = u.seq;
    }
    // What the page has taken stays only for one that reloads at once.
    this.updates = this.updates.filter((u) => u.seq > after);
    return { after: last, batches: [...batches].map(([slot, updates]) => ({ slot, updates })) };
  }

  /** Whether `file` is in a slot's folder, which the page may show (main.js /__tgfile). */
  holds(file) {
    const resolved = path.resolve(file);
    const relative = path.relative(this.root, resolved);
    if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) return false;
    return SLOT.test(relative.split(path.sep)[0]);
  }

  parameters(c) {
    return {
      '@type': 'setTdlibParameters',
      use_test_dc: false,
      database_directory: path.join(c.dir, 'db'),
      files_directory: path.join(c.dir, 'files'),
      database_encryption_key: c.key.toString('base64'),
      use_file_database: true,
      use_chat_info_database: true,
      use_message_database: true,
      use_secret_chats: true,
      api_id: this.keys.apiId,
      api_hash: this.keys.apiHash,
      system_language_code: c.lang,
      // "Active sessions" shows only "ErevosGram", as on the phone: no computer, no system version.
      device_model: 'ErevosGram',
      system_version: 'ErevosGram',
      application_version: this.version,
    };
  }

  /** Closes every client, as the app quits. */
  quit() {
    for (const slot of [...this.bySlot.keys()]) this.close(slot);
  }

  /** How many clients there are, closing ones too. */
  clients() {
    return this.bySlot.size;
  }

  /** Waits until every client has closed (each dropping its downloads), or `ms` have passed. */
  whenClosed(ms) {
    return new Promise((resolve) => {
      const started = Date.now();
      const look = () => {
        if (this.bySlot.size === 0 || Date.now() - started >= ms) resolve(this.bySlot.size === 0);
        else setTimeout(look, 25);
      };
      look();
    });
  }
}

/**
 * Deletes what TDLib downloaded in every slot's folder under `root` (each one's files folder), with
 * no TDLib loaded: as Erevos+ starts, after a run that ended by a crash or a kill, and as it quits.
 * What TDLib still holds on Windows goes at the next start.
 */
function dropDownloads(root) {
  let names = [];
  try {
    names = fs.readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && SLOT.test(d.name)).map((d) => d.name);
  } catch {
    return;
  }
  for (const name of names) {
    try {
      fs.rmSync(path.join(root, name, 'files'), { recursive: true, force: true });
    } catch (e) {
      console.warn('telegram: files:', e?.message);
    }
  }
}

// Requests the page never makes, which would let TDLib write or read where it should not: its log
// (to any file), its parameters and key (the shell's own), its tests.
const REFUSED = /^(setLogStream|setLogVerbosityLevel|setLogTagVerbosityLevel|addLogMessage|getLogStream|setTdlibParameters|setDatabaseEncryptionKey|test[A-Z]\w*)$/;

/**
 * Why the page's request (JSON text) is refused, or '' when TDLib may have it: a refused type
 * anywhere in it, a file the app would make (inputFileGenerated), or a local file outside what
 * TDLib may read: its slot's folder (`slotDir`), what was written for it to send (`out`), a file
 * the owner picked (`picked`, resolved paths).
 */
function refusedRequest(text, { slotDir, out, picked }) {
  let request;
  try {
    request = JSON.parse(text);
  } catch {
    return 'Not a request';
  }
  if (!request || typeof request !== 'object' || Array.isArray(request)) return 'Not a request';
  const within = (dir, file) => {
    const relative = path.relative(dir, file);
    return !!relative && !relative.startsWith('..') && !path.isAbsolute(relative);
  };
  const readable = (file) => {
    if (typeof file !== 'string' || !file) return false;
    const resolved = path.resolve(file);
    return picked.has(resolved) || path.dirname(resolved) === path.resolve(out) || within(path.resolve(slotDir), resolved);
  };
  const look = (o, depth) => {
    if (depth > 64) return 'Too deep';
    if (!o || typeof o !== 'object') return '';
    const type = Array.isArray(o) ? undefined : o['@type'];
    if (typeof type === 'string') {
      if (REFUSED.test(type)) return `Not allowed here: ${type}`;
      if (type === 'inputFileGenerated') return 'Not allowed here: inputFileGenerated';
      if (type === 'inputFileLocal' && !readable(o.path)) return 'Not a file Erevos+ may send';
    }
    for (const v of Object.values(o)) {
      const why = look(v, depth + 1);
      if (why) return why;
    }
    return '';
  };
  return look(request, 0);
}

/**
 * TDLib and the keys where this build has them: resources/tdjson beside the app (or TDJSON, to try
 * it from the source folder), and telegram-keys.json; else null, and there is no Telegram here.
 */
function findTelegram(appPath, resourcesPath) {
  const name = process.platform === 'win32' ? 'tdjson.dll' : process.platform === 'darwin' ? 'libtdjson.dylib' : 'libtdjson.so';
  const library = [process.env.TDJSON, resourcesPath && path.join(resourcesPath, 'tdjson', name)].find((p) => p && fs.existsSync(p));
  let keys = null;
  try {
    const kept = JSON.parse(fs.readFileSync(path.join(appPath, 'telegram-keys.json'), 'utf8'));
    if (Number.isInteger(kept.apiId) && kept.apiId > 0 && typeof kept.apiHash === 'string' && /^[0-9a-f]{32}$/.test(kept.apiHash)) keys = kept;
  } catch {
    // None in this build.
  }
  return library && keys ? { library, keys } : null;
}

module.exports = { Telegram, dropDownloads, findTelegram, refusedRequest, SLOT };
