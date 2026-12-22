// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

/**
 * Session in Erevos+ on a computer: the phone's Session (messenger/android Session.kt), the same ops
 * and events (messenger/docs/api.md), with Session's own library (lib.js), its onion network
 * (net.js) and its messages (protos.js). One account, made here or brought back with its 13 words,
 * its one-to-one chats and the groups it was invited to. Its keys are below -2^62 and its message
 * ids start with "ss:", as on the phone.
 *
 * It is an engine as desktop/engines.js takes them ({ init, call.async, next.async }): its state
 * (state.bin) is AES-GCM with the key the shell keeps sealed by the keyring (store.key), and the
 * pictures and files of its chats are sealed with the same key (sealed.js), as Signal's and
 * Messenger's are. A computer has no Session calls: their messages are not taken, nor sent.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { openWhole, seal: sealFile } = require('../sealed');
const { loadSessionLibrary } = require('./lib');
const mnemonic = require('./mnemonic');
const { FILE_ED, FILE_HOST, NetError, SessionNet } = require('./net');
const { ENUMS, decode, encode } = require('./protos');

/** Swarm message hashes, and taken-away message ids, kept so a swarm handing them out again changes nothing. */
const KEEP_SEEN = 5000;
const KEEP_LOG = 300;
// How many nodes must agree on the Session ID of a name (ONS), as in Session's own apps.
const ONS_NODES = 3;
const CONFIG_TTL = 30 * 24 * 60 * 60 * 1000;
const DAY14 = 14 * 24 * 60 * 60 * 1000;
const MOST_UPLOAD = 10_000_000;

const NS = { GROUP_MESSAGES: 11, GROUP_KEYS: 12, GROUP_INFO: 13, GROUP_MEMBERS: 14, REVOKED: -11 };
const KICKED_DOMAIN = 'SessionGroupKickedMessage';
const KEYCAPS = ['1️⃣', '2️⃣', '3️⃣', '4️⃣', '5️⃣', '6️⃣', '7️⃣', '8️⃣', '9️⃣', '🔟'];
// GroupMember.Status (libsession-util groups/members.hpp).
const ST = { INVITE_UNKNOWN: 0, INVITE_NOT_SENT: 1, INVITE_SENDING: 2, INVITE_FAILED: 3, INVITE_SENT: 4, INVITE_ACCEPTED: 5, PROMOTION_SENT: 10, PROMOTION_ACCEPTED: 11 };

const MIN64 = -(1n << 63n);
const LOW62 = (1n << 62n) - 1n;
const MAX64 = (1n << 63n) - 1n;
const SESSION_ID = /^05[0-9a-f]{64}$/;

const b64 = (b) => Buffer.from(b).toString('base64');
const hexToB64 = (h) => Buffer.from(h, 'hex').toString('base64');
const isGroup = (id) => typeof id === 'string' && id.length === 66 && id.startsWith('03');
const short = (id) => `${id.slice(0, 6)}…${id.slice(-4)}`;
const errText = (e) => String(e?.message ?? e);

/**
 * JSON with 64-bit keys (BigInt) written as whole numbers, never rounded: the page reads them as
 * text (lib/messenger.ts readJson), as it reads the phone's.
 */
function toJson(v) {
  if (typeof v === 'bigint') return v.toString();
  if (v === null || v === undefined) return 'null';
  if (Array.isArray(v)) return `[${v.map(toJson).join(',')}]`;
  if (Buffer.isBuffer(v)) return JSON.stringify(v.toString('base64'));
  if (typeof v === 'object') {
    return `{${Object.entries(v)
      .filter(([, x]) => x !== undefined)
      .map(([k, x]) => `${JSON.stringify(k)}:${toJson(x)}`)
      .join(',')}}`;
  }
  return JSON.stringify(v);
}

/** The shell's arguments (engines.js numbered), with every whole number too long for JavaScript kept as text. */
function readArgs(text) {
  let out = '';
  let i = 0;
  const s = String(text || '{}');
  while (i < s.length) {
    const c = s[i];
    if (c === '"') {
      let j = i + 1;
      while (j < s.length && s[j] !== '"') j += s[j] === '\\' ? 2 : 1;
      out += s.slice(i, j + 1);
      i = j + 1;
    } else if (c === '-' || (c >= '0' && c <= '9')) {
      const m = /^-?\d+(\.\d+)?([eE][+-]?\d+)?/.exec(s.slice(i));
      const n = m ? m[0] : c;
      out += !m || m[1] || m[2] || n.replace('-', '').length < 16 ? n : `"${n}"`;
      i += n.length;
    } else {
      out += c;
      i += 1;
    }
  }
  const o = JSON.parse(out);
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new Error('Not arguments');
  return o;
}

/** A 64-bit key given as a number or as text; 0n when it is none. */
function keyArg(v) {
  if (typeof v === 'bigint') return v;
  if (typeof v === 'number' && Number.isSafeInteger(v)) return BigInt(v);
  if (typeof v === 'string' && /^-?\d{1,19}$/.test(v)) return BigInt(v);
  return 0n;
}

const str = (v) => (typeof v === 'string' ? v : v === undefined || v === null ? '' : String(v));
const int = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.trunc(v) : typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : 0);
const arr = (v) => (Array.isArray(v) ? v : []);

/** The first 8 bytes of SHA-256(text), as a signed 64-bit number. */
function digest64(text) {
  const d = crypto.createHash('sha256').update(text, 'utf8').digest();
  return d.readBigUInt64BE(0);
}

function timerText(secs) {
  let n;
  let one;
  let many;
  if (secs % 604_800 === 0) [n, one, many] = [secs / 604_800, 'εβδομάδα', 'εβδομάδες'];
  else if (secs % 86_400 === 0) [n, one, many] = [secs / 86_400, 'ημέρα', 'ημέρες'];
  else if (secs % 3_600 === 0) [n, one, many] = [secs / 3_600, 'ώρα', 'ώρες'];
  else if (secs % 60 === 0) [n, one, many] = [secs / 60, 'λεπτό', 'λεπτά'];
  else [n, one, many] = [secs, 'δευτερόλεπτο', 'δευτερόλεπτα'];
  return `${n} ${n === 1 ? one : many}`;
}

const MEDIA_EXT = {
  'image/jpeg': '.jpg',
  'image/png': '.png',
  'image/gif': '.gif',
  'image/webp': '.webp',
  'video/mp4': '.mp4',
  'video/quicktime': '.mov',
  'video/webm': '.webm',
  'audio/mpeg': '.mp3',
  'audio/mp4': '.m4a',
  'audio/aac': '.aac',
  'audio/ogg': '.ogg',
  'application/pdf': '.pdf',
};

/** A message of theirs makes its chat unread only when it is after what was read there. */
const isNew = (ms, readMs) => ms > readMs;

class SessionEngine {
  /** @param {string} library Session's library (liberevos_session.so, erevos_session.dll) */
  constructor(library) {
    this.library = library;
    this.available = false;
    this.ready = false;
    this.log = [];
    this.events = [];
    this.waiting = [];
    this.reset();
    this.running = false;
    this.generation = 0;
    this.saveTimer = null;
    this.call = { async: (op, args, cb) => this.callText(op, args).then((t) => cb(null, t), (e) => cb(e)) };
    this.next = { async: (ms, cb) => this.nextEvent(ms).then((t) => cb(null, t), (e) => cb(e)) };
  }

  reset() {
    this.account = null;
    this.myName = '';
    this.lastHash = '';
    this.seen = new Set();
    /**
     * Messages taken away here (deleted, unsent, gone after their timer). A swarm can hand them out
     * again, and they must not come back as new.
     */
    this.gone = new Set();
    /** @type {Map<string, any>} */
    this.chats = new Map();
    /** @type {Map<string, string>} */
    this.names = new Map();
    /** @type {Map<string, string>} */
    this.byKey = new Map();
    /** @type {Map<string, any>} */
    this.groups = new Map();
    /** @type {Map<string, string>} */
    this.pollIds = new Map();
  }

  // ---- the engine, as engines.js takes it ----

  init(dir, keyhex) {
    this.dir = dir;
    this.key = Buffer.from(keyhex, 'hex');
    try {
      this.lib = loadSessionLibrary(this.library);
      this.lib.call('hash32', { data: '' });
      this.net = new SessionNet(this.lib, (line) => this.note(line));
      this.available = true;
    } catch (e) {
      this.note(`library: ${errText(e)}`);
      this.available = false;
    }
  }

  emit(o) {
    const text = toJson(o);
    const wake = this.waiting.shift();
    if (wake) wake(text);
    else {
      this.events.push(text);
      if (this.events.length > 20_000) this.events.splice(0, this.events.length - 20_000);
    }
  }

  nextEvent(ms) {
    if (this.events.length) return Promise.resolve(this.events.shift());
    return new Promise((resolve) => {
      let done = false;
      const wake = (text) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        resolve(text);
      };
      const timer = setTimeout(() => {
        done = true;
        this.waiting = this.waiting.filter((w) => w !== wake);
        resolve('');
      }, ms);
      this.waiting.push(wake);
    });
  }

  note(line) {
    this.log.push(line);
    while (this.log.length > KEEP_LOG) this.log.shift();
  }

  async callText(op, argsText) {
    try {
      const a = readArgs(argsText);
      const out = await this.run(op, a);
      return toJson({ ok: out === undefined ? null : out });
    } catch (e) {
      this.note(`${op}: ${errText(e)}`);
      return toJson({ error: errText(e) });
    }
  }

  // ---- keys ----

  /** Whether a chat or person key belongs to Session. */
  isKey(key) {
    return key < -(1n << 62n);
  }

  keyOf(id) {
    const v = digest64(`erevos-session:${id}`);
    const k = MIN64 + (v & LOW62);
    this.byKey.set(k.toString(), id);
    return k;
  }

  idOf(key) {
    return this.byKey.get(keyArg(key).toString());
  }

  pollKey(msgId) {
    const k = digest64(`erevos-session-poll:${msgId}`) & MAX64;
    this.pollIds.set(k.toString(), msgId);
    return k;
  }

  // ---- the calls ----

  async run(op, a) {
    // Tor's door for all Session sends (net.js): none on a computer yet.
    if (op === 'setProxy') {
      this.net?.setProxy(str(a.url), a.required === true);
      return true;
    }
    if (!this.available) throw new Error('Session is not available');
    switch (op) {
      case 'open':
        this.open();
        return { registered: this.ready };
      case 'loggedIn':
        return { registered: this.ready };
      case 'create':
        return this.create(str(a.name));
      case 'restore':
        return this.restore(str(a.words), str(a.name));
      case 'words':
        return mnemonic.encode(this.me().seed);
      case 'sessionId':
        return this.me().id;
      case 'start':
        return this.start();
      case 'stop':
        // The app is locked: nothing is read until it starts again.
        this.stopPolling();
        return true;
      case 'logout':
        this.logout();
        return true;
      case 'backupState':
        return this.backupState();
      case 'restoreState':
        this.restoreState(str(a.state));
        return true;
      case 'log':
        return this.log.join('\n');
      case 'setProfile':
        this.myName = str(a.given).trim();
        this.save();
        return true;
      case 'messages':
        return this.messages(a.thread);
      case 'sendText':
        return this.sendText(a.thread, str(a.text), str(a.replyTo));
      case 'sendMedia':
        return this.sendMedia(a);
      case 'react':
        return this.react(str(a.id), str(a.emoji));
      case 'unsend':
        return this.unsend(str(a.id));
      case 'deleteForMe':
        return this.deleteForMe(str(a.id));
      case 'forward':
        return this.forward(str(a.id), arr(a.to));
      case 'markRead':
        this.markRead(a.thread);
        return true;
      case 'markAllRead':
        this.markAll();
        return true;
      case 'contacts':
        return this.contacts();
      case 'searchPeople':
        return this.search(str(a.query));
      case 'startChat':
        return this.startChat(a);
      case 'members':
        return this.members(a.thread);
      case 'createGroup':
        return this.createGroup(str(a.title), arr(a.people));
      case 'renameGroup':
        await this.renameGroup(this.groupFor(a.thread), str(a.title));
        return true;
      case 'addMembers':
        await this.addMembers(this.groupFor(a.thread), this.peopleOf(arr(a.people)));
        return true;
      case 'removeMember':
        await this.removeMember(this.groupFor(a.thread), this.personOf(a.person));
        return true;
      case 'setAdmin':
        await this.promote(this.groupFor(a.thread), this.personOf(a.person), a.admin === true);
        return true;
      case 'leaveGroup':
        await this.leaveGroup(this.groupFor(a.thread));
        return true;
      case 'createPoll':
        return this.createPoll(a.thread, str(a.question), arr(a.options));
      case 'votePoll':
        await this.votePoll(a.poll, arr(a.selected));
        return true;
      case 'callSend':
        throw new Error('Session calls are not on a computer');
      case 'pin':
        this.pin(str(a.id), true);
        return true;
      case 'unpin':
        this.pin(str(a.id), false);
        return true;
      default:
        throw new Error(`unknown op ${op}`);
    }
  }

  me() {
    if (!this.account) throw new Error('not signed in');
    return this.account;
  }

  accountOf(seed) {
    if (seed.length !== 16) throw new Error('seed must be 16 bytes');
    const k = this.lib.call('keys', { seed: seed.toString('hex') });
    return { seed: Buffer.from(seed), edSecret: k.edSecret, edPublic: k.edPublic, id: `05${k.xPublic}` };
  }

  // ---- account ----

  get stateFile() {
    return path.join(this.dir, 'state.bin');
  }

  seal(plain) {
    const iv = crypto.randomBytes(12);
    const c = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    return Buffer.concat([iv, c.update(plain), c.final(), c.getAuthTag()]);
  }

  unseal(data) {
    if (data.length < 12 + 16) throw new Error('too short');
    const d = crypto.createDecipheriv('aes-256-gcm', this.key, data.subarray(0, 12));
    d.setAuthTag(data.subarray(data.length - 16));
    return Buffer.concat([d.update(data.subarray(12, data.length - 16)), d.final()]);
  }

  open() {
    if (this.account) return;
    if (!fs.existsSync(this.stateFile)) return;
    // A kept account that does not open is an error, never "no account": making a new one over it
    // would lose its seed.
    let o;
    try {
      o = readArgs(this.unseal(fs.readFileSync(this.stateFile)).toString('utf8'));
    } catch (e) {
      throw new Error(`Ο λογαριασμός Session δεν ανοίγει (keyring): ${errText(e)}`);
    }
    this.account = this.accountOf(Buffer.from(str(o.seed), 'hex'));
    this.myName = str(o.name);
    this.lastHash = str(o.lastHash);
    for (const h of arr(o.seen)) this.seen.add(str(h));
    for (const h of arr(o.gone)) this.gone.add(str(h));
    for (const [k, v] of Object.entries(o.names ?? {})) this.names.set(k, str(v));
    for (const c of arr(o.chats)) {
      const chat = this.newChat(str(c.id));
      Object.assign(chat, {
        name: str(c.name),
        lastMs: int(c.lastMs),
        snippet: str(c.snippet),
        unread: c.unread === true,
        readMs: int(c.readMs),
        theyAsked: c.theyAsked === true,
        answered: c.answered === true,
        expireType: int(c.expireType),
        expireSecs: int(c.expireSecs),
        pinned: str(c.pinned),
      });
      for (const m of arr(c.messages)) {
        const reply = m.replyTo && typeof m.replyTo === 'object' && !Array.isArray(m.replyTo) ? { ...m.replyTo, sender: keyArg(m.replyTo.sender) } : null;
        const msg = this.newMsg(str(m.id), str(m.sender), str(m.text), int(m.ms), m.mine === true, arr(m.atts), reply);
        for (const [who, e] of Object.entries(m.reactions ?? {})) msg.reactions.set(who, str(e));
        msg.expires = int(m.expires);
        msg.expireFromRead = m.fromRead === true;
        msg.mark = Math.min(2, Math.max(0, int(m.mark)));
        chat.messages.push(msg);
      }
      this.chats.set(chat.id, chat);
    }
    for (const j of arr(o.groups)) {
      const g = this.newGroup(str(j.id), Buffer.from(str(j.auth), 'hex'));
      g.accepted = j.accepted === true;
      g.answered = j.answered === true;
      g.inviter = str(j.inviter);
      g.gone = j.gone === true;
      g.admin = str(j.admin) || null;
      for (const [k, v] of Object.entries(j.last ?? {})) if (/^-?\d+$/.test(k)) g.last.set(Number(k), str(v));
      g.dInfo = str(j.dInfo);
      g.dMembers = str(j.dMembers);
      g.dKeys = str(j.dKeys);
      this.groups.set(g.id, g);
    }
    this.ready = true;
  }

  newChat(id) {
    return {
      id,
      name: '',
      lastMs: 0,
      snippet: '',
      unread: false,
      /** The time of the newest message of theirs read here: one at or before it is read even when it comes again. */
      readMs: 0,
      /** They wrote first and we have not answered yet: our first reply also accepts the request. */
      theyAsked: false,
      answered: false,
      /** Disappearing messages: 0 off, 1 after read, 2 after send; and the seconds. */
      expireType: 0,
      expireSecs: 0,
      /** The message pinned in this chat (kept here only: Session has no pins). */
      pinned: '',
      messages: [],
    };
  }

  newMsg(id, sender, text, ms, mine, atts, replyTo) {
    // mark: ours, 1 they got it, 2 they read it (Session sends read receipts only, when the reader has them on; #110).
    return { id, sender, text, ms, mine, atts, replyTo, reactions: new Map(), expires: 0, expireFromRead: false, mark: 0 };
  }

  /**
   * A Session group we are in. Its state (name, members, the keys its messages are encrypted with)
   * is three configs kept in the group's own swarm, read with the member key the invitation brought
   * (`auth`); they are open in the library under `h` while this runs.
   */
  newGroup(id, auth) {
    return {
      id,
      auth,
      accepted: false,
      answered: false,
      inviter: '',
      gone: false,
      /** The group's own secret key (64 bytes, hex) when we are one of its admins. */
      admin: null,
      refused: 0,
      last: new Map(),
      dInfo: '',
      dMembers: '',
      dKeys: '',
      h: 0,
      /** What is done to the group, one at a time. */
      chain: Promise.resolve(),
    };
  }

  chatOrNew(id) {
    let c = this.chats.get(id);
    if (!c) {
      c = this.newChat(id);
      c.name = this.names.get(id) ?? '';
      this.chats.set(id, c);
    }
    return c;
  }

  create(name) {
    if (this.account || fs.existsSync(this.stateFile)) throw new Error('there is already a Session account here');
    const acc = this.accountOf(crypto.randomBytes(16));
    this.account = acc;
    this.myName = name.trim();
    this.saveNow();
    this.ready = true;
    return { id: acc.id, words: mnemonic.encode(acc.seed) };
  }

  restore(words, name) {
    if (this.account || fs.existsSync(this.stateFile)) throw new Error('there is already a Session account here');
    const seed = mnemonic.decode(words);
    if (!seed) throw new Error('wrong words');
    const acc = this.accountOf(seed);
    this.account = acc;
    this.myName = name.trim();
    this.lastHash = '';
    this.saveNow();
    this.ready = true;
    return { id: acc.id };
  }

  /** Stops polling: one still in a request ends as it comes back, as its number is no longer the one wanted. */
  stopPolling() {
    this.running = false;
    this.generation++;
    if (this.wakeTimer) {
      clearTimeout(this.wakeTimer.timer);
      this.wakeTimer.resolve();
      this.wakeTimer = null;
    }
  }

  closeGroups() {
    try {
      this.lib?.call('groupCloseAll');
    } catch {
      // Nothing open.
    }
    for (const g of this.groups.values()) g.h = 0;
  }

  logout() {
    this.stopPolling();
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.closeGroups();
    this.reset();
    // Everything of the account goes; the key the shell keeps sealed here (store.key) stays, as
    // the state of an account made next is encrypted with it.
    for (const name of fs.existsSync(this.dir) ? fs.readdirSync(this.dir) : []) {
      if (name !== 'store.key') fs.rmSync(path.join(this.dir, name), { recursive: true, force: true });
    }
    this.ready = false;
  }

  save() {
    clearTimeout(this.saveTimer);
    this.saveTimer = setTimeout(() => {
      this.saveTimer = null;
      this.saveNow();
    }, 2000);
  }

  saveNow() {
    const text = this.stateText();
    if (text === null) return;
    try {
      fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
      const tmp = path.join(this.dir, 'state.tmp');
      fs.writeFileSync(tmp, this.seal(Buffer.from(text, 'utf8')), { mode: 0o600 });
      fs.renameSync(tmp, this.stateFile);
    } catch (e) {
      this.note(`save: ${errText(e)}`);
    }
  }

  // ---- backups (Erevos+'s lib/backup-networks.ts) ----

  /** The whole account as it is kept, in the clear, for a backup that seals it with its own password; null with no account. */
  backupState() {
    this.open();
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.saveNow();
    return this.stateText();
  }

  /**
   * Puts an account from a backup back here, sealed with this computer's key. Only where there is no
   * account, or the same one (same seed): another account here is never replaced ("other-account").
   * Written beside the kept state first and put in its place in one rename. The next open() starts it.
   */
  restoreState(text) {
    const o = JSON.parse(text);
    const seed = str(o.seed);
    this.accountOf(Buffer.from(seed, 'hex'));
    let here = this.account ? this.account.seed.toString('hex') : null;
    if (here === null && fs.existsSync(this.stateFile)) {
      try {
        here = str(JSON.parse(this.unseal(fs.readFileSync(this.stateFile)).toString('utf8')).seed);
      } catch {
        throw new Error('the Session account here does not open');
      }
    }
    if (here !== null && here.toLowerCase() !== seed.toLowerCase()) throw new Error('other-account');
    fs.mkdirSync(this.dir, { recursive: true, mode: 0o700 });
    const tmp = path.join(this.dir, 'restore.tmp');
    fs.writeFileSync(tmp, this.seal(Buffer.from(text, 'utf8')), { mode: 0o600 });
    this.stopPolling();
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.closeGroups();
    this.reset();
    this.ready = false;
    try {
      fs.renameSync(tmp, this.stateFile);
    } catch {
      fs.rmSync(tmp, { force: true });
      throw new Error('could not keep the Session account');
    }
  }

  /** The state as saveNow() keeps it, in the clear; null with no account. */
  stateText() {
    const acc = this.account;
    if (!acc) return null;
    const chats = [...this.chats.values()].map((c) => ({
      id: c.id,
      name: c.name,
      lastMs: c.lastMs,
      snippet: c.snippet,
      unread: c.unread,
      readMs: c.readMs,
      theyAsked: c.theyAsked,
      answered: c.answered,
      expireType: c.expireType,
      expireSecs: c.expireSecs,
      pinned: c.pinned,
      messages: c.messages.slice(-1000).map((m) => ({
        id: m.id,
        sender: m.sender,
        text: m.text,
        ms: m.ms,
        mine: m.mine,
        atts: m.atts,
        replyTo: m.replyTo ?? null,
        reactions: Object.fromEntries(m.reactions),
        expires: m.expires,
        fromRead: m.expireFromRead,
        mark: m.mark,
      })),
    }));
    const groups = [...this.groups.values()].map((g) => ({
      id: g.id,
      auth: g.auth.toString('hex'),
      accepted: g.accepted,
      answered: g.answered,
      inviter: g.inviter,
      gone: g.gone,
      admin: g.admin ?? '',
      last: Object.fromEntries([...g.last].map(([k, v]) => [String(k), v])),
      dInfo: g.dInfo,
      dMembers: g.dMembers,
      dKeys: g.dKeys,
    }));
    // The keys in replies are whole 64-bit numbers, as the phone keeps them (a backup goes between them).
    return toJson({
      seed: acc.seed.toString('hex'),
      name: this.myName,
      lastHash: this.lastHash,
      seen: [...this.seen].slice(-KEEP_SEEN),
      gone: [...this.gone].slice(-KEEP_SEEN),
      names: Object.fromEntries(this.names),
      chats,
      groups,
    });
  }

  // ---- start and receiving ----

  start() {
    this.open();
    const acc = this.me();
    const self = this.keyOf(acc.id);
    for (const id of [...this.chats.keys()]) this.emitChat(id);
    if (!this.running) {
      this.running = true;
      void this.pollForever(this.generation);
    }
    return { self, id: acc.id };
  }

  pause(ms, gen) {
    if (gen !== this.generation) return Promise.resolve();
    return new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.wakeTimer = null;
        resolve();
      }, ms);
      this.wakeTimer = { timer, resolve };
    });
  }

  async pollForever(gen) {
    let wait = 3000;
    let wasOk = false;
    while (this.running && gen === this.generation) {
      try {
        await this.pollOnce(gen);
        if (gen !== this.generation) return;
        if (!wasOk) this.emit({ type: 'status', network: 'session', status: 'συνδέθηκε' });
        wasOk = true;
        // As the phone while the app is on screen.
        wait = 3000;
      } catch (e) {
        if (gen !== this.generation) return;
        this.note(`poll: ${errText(e)}`);
        if (wasOk) this.emit({ type: 'status', network: 'session', status: 'επανασύνδεση' });
        wasOk = false;
        wait = Math.min(wait * 2, 60_000);
      }
      await this.pause(wait, gen);
    }
  }

  remember(hash) {
    if (this.seen.has(hash)) return false;
    this.seen.add(hash);
    while (this.seen.size > KEEP_SEEN) this.seen.delete(this.seen.values().next().value);
    return true;
  }

  sign(skHex, text) {
    const msg = Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8');
    return hexToB64(this.lib.call('sign', { sk: skHex, msg: b64(msg) }));
  }

  /** One round of polling, of generation `gen`: what comes back after a stop is not taken. */
  async pollOnce(gen) {
    const acc = this.me();
    let r;
    do {
      const ts = this.net.now();
      const p = { pubkey: acc.id, pubkey_ed25519: acc.edPublic, timestamp: ts, signature: this.sign(acc.edSecret, `retrieve${ts}`) };
      if (this.lastHash) p.last_hash = this.lastHash;
      r = await this.net.toSwarm(acc.id, 'retrieve', p);
      if (gen !== this.generation) return;
      const list = arr(r?.messages);
      for (const m of list) {
        const hash = str(m?.hash);
        if (this.remember(hash)) {
          try {
            this.take(str(m?.data), hash);
          } catch (e) {
            this.note(`message: ${errText(e)}`);
          }
        }
        this.lastHash = hash;
      }
      if (list.length > 0) this.save();
    } while (r?.more === true && this.running && gen === this.generation);
    if (gen !== this.generation) return;
    await this.pollGroups(gen);
  }

  senderOf(hex) {
    return hex.length === 66 ? hex : `05${hex}`;
  }

  take(data, hash) {
    const acc = this.me();
    const env = this.lib.call('decode1o1', { sk: acc.edSecret, data });
    this.handle(decode('Content', Buffer.from(env.content, 'base64')), this.senderOf(env.sender), Number(env.ts), null, hash);
  }

  /** One decrypted message, from a one-to-one chat (`group` null) or from a group. */
  handle(c, sender, ts, group, hash) {
    const acc = this.me();
    const fromMe = sender === acc.id;
    if (c.dataMessage) {
      const dm = c.dataMessage;
      if (dm.profile && str(dm.profile.displayName).trim() && !fromMe) this.setName(sender, dm.profile.displayName);
      if (dm.groupUpdateMessage) {
        this.groupUpdate(dm.groupUpdateMessage, sender, ts, group, hash);
        return;
      }
      // Our own message from another device carries the chat in syncTarget.
      let chatId = group;
      if (!chatId) {
        if (fromMe) {
          chatId = str(dm.syncTarget);
          if (!chatId) return;
        } else chatId = sender;
      }
      if (dm.reaction) {
        const r = dm.reaction;
        const target = `ss:${r.id ?? 0}:${str(r.author)}`;
        const emoji = r.action === ENUMS.REMOVE ? '' : str(r.emoji);
        const m = this.findMsg(target);
        if (m) {
          if (!emoji) m.reactions.delete(sender);
          else m.reactions.set(sender, emoji);
        }
        this.emit({ type: 'reaction', id: target, actor: this.keyOf(sender), emoji });
        if (m) this.emitVotes(m);
        this.save();
        return;
      }
      // The sender's disappearing setting for this chat comes with each of its messages (a group's
      // own setting is in its info config, read when polling).
      const type = 'expirationType' in c ? c.expirationType : 0;
      const secs = 'expirationTimer' in c ? c.expirationTimer : 0;
      const timerUpdate = ((dm.flags ?? 0) & ENUMS.EXPIRATION_TIMER_UPDATE) !== 0;
      if (group === null && ('expirationType' in c || timerUpdate)) {
        const chat = this.chatOrNew(chatId);
        chat.expireType = secs > 0 ? type : 0;
        chat.expireSecs = secs;
      }
      const text = timerUpdate
        ? secs === 0
          ? '⏱ Τα μηνύματα δεν εξαφανίζονται πια'
          : `⏱ Τα μηνύματα εξαφανίζονται μετά από ${timerText(secs)}`
        : str(dm.body);
      const pointers = arr(dm.attachments);
      const atts = pointers.map((p) => this.attJson(p, ''));
      if (!text && atts.length === 0) return;
      let reply = null;
      if (dm.quote) {
        const q = dm.quote;
        const author = str(q.author);
        reply = { id: `ss:${q.id ?? 0}:${author}`, text: str(q.text), sender: this.keyOf(author), name: author === acc.id ? '' : this.nameOf(author) };
      }
      const id = `ss:${ts}:${sender}`;
      const msg = this.newMsg(id, sender, text, ts, fromMe, atts, reply);
      if (!timerUpdate && secs > 0 && type !== 0) {
        msg.expires = secs;
        // "After read" (1) starts when it is seen; "after send" (2) at once.
        msg.expireFromRead = type === 1 && !fromMe;
      }
      this.addMessage(chatId, msg, !fromMe);
      pointers.forEach((p, i) => this.fetch(chatId, id, i, p));
    }
    if (c.unsendRequest) {
      const u = c.unsendRequest;
      if (str(u.author) === sender) {
        const id = `ss:${u.timestamp ?? 0}:${u.author}`;
        let chatId = null;
        for (const ch of this.chats.values()) {
          if (group !== null && ch.id !== group) continue;
          const before = ch.messages.length;
          ch.messages = ch.messages.filter((m) => m.id !== id);
          if (ch.messages.length !== before) {
            chatId = ch.id;
            break;
          }
        }
        this.forget(id);
        // Taken back by who sent it: its files go too, as on Android.
        if (chatId !== null) this.dropMedia(id);
        if (chatId !== null) this.emit({ type: 'deleted', thread: this.keyOf(chatId), id });
        this.save();
      }
    }
    // A computer has no Session calls: their messages are not taken (the phone rings).
    if (group === null && c.callMessage && !fromMe) this.note('a call: not on a computer');
    if (group === null && c.receiptMessage && !fromMe) this.takeReceipt(c.receiptMessage, sender);
    if (group === null && c.messageRequestResponse) {
      const r = c.messageRequestResponse;
      if (r.profile && str(r.profile.displayName).trim()) this.setName(sender, r.profile.displayName);
      const chat = this.chats.get(sender);
      if (chat) chat.answered = true;
    }
  }

  // ---- groups: the library ----

  /** The group open in the library, from its saved state the first time. */
  keysOf(g) {
    if (g.h) return g.h;
    const open = (useDumps) =>
      this.lib.call('groupOpen', {
        sk: this.me().edSecret,
        pub: g.id.slice(2),
        admin: g.admin ?? '',
        dInfo: useDumps ? g.dInfo : '',
        dMembers: useDumps ? g.dMembers : '',
        dKeys: useDumps ? g.dKeys : '',
      });
    try {
      g.h = open(true);
    } catch (e) {
      // A saved state that does not load is read again from the swarm.
      this.note(`group state: ${errText(e)}`);
      g.last.clear();
      g.h = open(false);
    }
    return g.h;
  }

  gc(g, op, args = {}) {
    return this.lib.call('groupCall', { ...args, h: this.keysOf(g), op });
  }

  dumpAll(g) {
    const d = this.gc(g, 'dump');
    g.dInfo = d.info;
    g.dMembers = d.members;
    g.dKeys = d.keys;
  }

  /** `fn` for group `g`, after what is being done to it. */
  serial(g, fn) {
    const run = g.chain.then(fn, fn);
    g.chain = run.catch(() => undefined);
    return run;
  }

  // ---- groups: receiving ----

  /** Whether an admin of `groupId` signed `text` (invitations and the notices of changes are). */
  signedByGroup(groupId, text, sig) {
    if (!sig || sig.length !== 64) return false;
    try {
      return this.lib.call('verify', { pk: groupId.slice(2), sig: Buffer.from(sig).toString('hex'), msg: b64(Buffer.from(text, 'utf8')) }) === true;
    } catch {
      return false;
    }
  }

  groupUpdate(u, sender, ts, group, _hash) {
    const acc = this.me();
    if (u.inviteMessage) {
      if (group === null && sender !== acc.id) this.invited(u.inviteMessage, sender, ts);
      return;
    }
    if (u.promoteMessage) {
      if (group === null && sender !== acc.id) this.promoted(u.promoteMessage, sender, ts);
      return;
    }
    if (group === null) return;
    const who = sender === acc.id ? 'Εσύ' : this.nameOf(sender);
    const list = (ids) => ids.map((id) => (id === acc.id ? 'εσένα' : this.nameOf(id))).join(', ');
    let text;
    if (u.infoChangeMessage) {
      const m = u.infoChangeMessage;
      // An enum left out is its first value (proto2), as the phone reads it.
      const type = m.type ?? ENUMS.NAME;
      if (!this.signedByGroup(group, `INFO_CHANGE${type}${ts}`, m.adminSignature)) return;
      if (type === ENUMS.NAME) text = `✏ ${who}: νέο όνομα ομάδας «${str(m.updatedName)}»`;
      else if (type === ENUMS.AVATAR) text = `🖼 ${who} άλλαξε την εικόνα της ομάδας`;
      else if (type === ENUMS.DISAPPEARING_MESSAGES) {
        text = !m.updatedExpiration ? `⏱ ${who}: τα μηνύματα δεν εξαφανίζονται πια` : `⏱ ${who}: τα μηνύματα εξαφανίζονται μετά από ${timerText(m.updatedExpiration)}`;
      } else return;
    } else if (u.memberChangeMessage) {
      const m = u.memberChangeMessage;
      const type = m.type ?? ENUMS.ADDED;
      if (!this.signedByGroup(group, `MEMBER_CHANGE${type}${ts}`, m.adminSignature)) return;
      const people = list(arr(m.memberSessionIds));
      if (type === ENUMS.ADDED) text = `➕ ${who} πρόσθεσε: ${people}`;
      else if (type === ENUMS.REMOVED) text = `➖ ${who} αφαίρεσε: ${people}`;
      else if (type === ENUMS.PROMOTED) text = `⭐ ${who} έκανε διαχειριστή: ${people}`;
      else return;
    } else if (u.memberLeftMessage || u.memberLeftNotificationMessage) {
      text = `🚪 ${who} έφυγε από την ομάδα`;
    } else if (u.inviteResponse && u.inviteResponse.isApproved === true) {
      text = `👋 ${who} μπήκε στην ομάδα`;
    } else return;
    this.addMessage(group, this.newMsg(`ss:${ts}:${sender}`, sender, text, ts, sender === acc.id, [], null), sender !== acc.id);
    // What an admin of ours does about it: mark the newcomer accepted, take out who left.
    const g = this.groups.get(group);
    if (!g || !g.admin || sender === acc.id) return;
    if (u.inviteResponse && u.inviteResponse.isApproved === true) {
      this.serial(g, async () => {
        const row = this.gc(g, 'state').members.find((m) => m.id === sender);
        if (row && row.status !== ST.INVITE_ACCEPTED && !this.adminOrPromoted(row)) {
          this.gc(g, 'member', { id: sender, set: 'inviteAccepted' });
          await this.pushConfigs(g);
        }
      }).catch((e) => this.note(`group accept: ${errText(e)}`));
    } else if (u.memberLeftMessage) {
      this.serial(g, () => this.dropMembers(g, [sender], false)).catch((e) => this.note(`group left: ${errText(e)}`));
    }
  }

  adminOrPromoted(row) {
    return row.admin === true || row.status === ST.PROMOTION_SENT || row.status === ST.PROMOTION_ACCEPTED;
  }

  /**
   * Made an admin: the message carries the group's own key seed, which must give the group's id.
   * Kept, the configs reloaded with it, and our row marked as having accepted.
   */
  promoted(m, from, ts) {
    const acc = this.me();
    let pair;
    try {
      pair = this.lib.call('edFromSeed', { seed: Buffer.from(m.groupIdentitySeed ?? []).toString('hex') });
    } catch {
      return;
    }
    const id = `03${pair.public}`;
    const g = this.groups.get(id);
    if (!g || g.gone) {
      this.note('promotion for a group we are not in');
      return;
    }
    g.admin = pair.secret;
    this.gc(g, 'loadAdmin', { sk: pair.secret });
    if (this.gc(g, 'state').members.some((r) => r.id === acc.id)) this.gc(g, 'member', { id: acc.id, set: 'promotionAccepted' });
    this.dumpAll(g);
    g.accepted = true;
    this.addMessage(id, this.newMsg(`ss:${ts}:${from}`, from, `⭐ ${this.nameOf(from)} σε έκανε διαχειριστή της ομάδας.`, ts, false, [], null), true);
    this.serial(g, () => this.pushConfigs(g)).catch((e) => this.note(`group promoted: ${errText(e)}`));
    this.emit({ type: 'members', thread: this.keyOf(id) });
  }

  /**
   * An invitation, signed by the group's key: the group is kept with the member key it brought.
   * From someone we already talk with it is accepted at once; otherwise it waits as a chat that says
   * who invited us, and our first message there accepts it.
   */
  invited(m, inviter, ts) {
    const acc = this.me();
    const id = str(m.groupSessionId).toLowerCase();
    if (!isGroup(id)) return;
    if (!this.signedByGroup(id, `INVITE${acc.id}${ts}`, m.adminSignature)) {
      this.note('invite: bad signature');
      return;
    }
    const known = (() => {
      const c = this.chats.get(inviter);
      return !!c && (c.answered || c.messages.some((x) => x.mine));
    })();
    const name = str(m.name);
    const old = this.groups.get(id);
    if (old && !old.gone) {
      // Already in it: the admin may have lost our answer and invited again; answer again.
      if (old.accepted) this.serial(old, () => this.answerInvite(old, true)).catch(() => undefined);
      return;
    }
    // A new invitation after being removed starts over with the new member key.
    if (old?.h) {
      try {
        this.lib.call('groupClose', { h: old.h });
      } catch {
        // Not open.
      }
    }
    const g = this.newGroup(id, Buffer.from(m.memberAuthData ?? []));
    g.inviter = inviter;
    g.accepted = known;
    this.groups.set(id, g);
    if (!this.names.has(id)) this.names.set(id, name);
    this.chatOrNew(id).name = name || (this.names.get(id) ?? '');
    const text = known
      ? `📨 ${this.nameOf(inviter)} σε πρόσθεσε στην ομάδα «${name}».`
      : `📨 ${this.nameOf(inviter)} σε προσκαλεί στην ομάδα «${name}». Γράψε ένα μήνυμα εδώ για να μπεις.`;
    this.addMessage(id, this.newMsg(`ss:${ts}:${inviter}`, inviter, text, ts, false, [], null), true);
    this.save();
    if (known) this.serial(g, () => this.answerInvite(g)).catch((e) => this.note(`group answer: ${errText(e)}`));
  }

  /** Reads one namespace of a group's swarm from where we stopped, signed with our member key. */
  async groupRetrieve(g, ns) {
    const out = [];
    let r;
    do {
      const ts = this.net.now();
      const p = { pubkey: g.id, namespace: ns, timestamp: ts };
      this.authInto(g, `retrieve${ns}${ts}`, p);
      const last = g.last.get(ns);
      if (last) p.last_hash = last;
      r = await this.net.toSwarm(g.id, 'retrieve', p);
      const list = arr(r?.messages);
      out.push(...list);
      if (list.length > 0) g.last.set(ns, str(list[list.length - 1]?.hash));
    } while (r?.more === true && this.running && out.length < 5000);
    return out;
  }

  async pollGroups(gen) {
    const list = [...this.groups.values()].filter((g) => g.accepted && !g.gone);
    for (const g of list) {
      if (!this.running || gen !== this.generation) return;
      try {
        await this.serial(g, () => this.pollGroup(g));
        g.refused = 0;
      } catch (e) {
        this.note(`group ${g.id.slice(0, 8)}: ${errText(e)}`);
        // Refused again and again: our member key was revoked, we were removed.
        if (e instanceof NetError && e.code === 401 && ++g.refused >= 5) this.removedFrom(g, false);
      }
    }
  }

  async pollGroup(g) {
    const acc = this.me();
    // Keys first: they open the other two configs and the messages.
    const keyMsgs = await this.groupRetrieve(g, NS.GROUP_KEYS);
    const infoMsgs = await this.groupRetrieve(g, NS.GROUP_INFO);
    const memberMsgs = await this.groupRetrieve(g, NS.GROUP_MEMBERS);
    for (const m of keyMsgs) {
      try {
        this.gc(g, 'loadKey', { data: str(m?.data), hash: str(m?.hash), ts: int(m?.timestamp) });
      } catch (e) {
        this.note(`group keys: ${errText(e)}`);
      }
    }
    const merged = (list) => list.map((m) => ({ hash: str(m?.hash), data: str(m?.data) }));
    if (infoMsgs.length) {
      try {
        this.gc(g, 'mergeInfo', { msgs: merged(infoMsgs) });
      } catch (e) {
        this.note(`group info: ${errText(e)}`);
      }
    }
    if (memberMsgs.length) {
      try {
        this.gc(g, 'mergeMembers', { msgs: merged(memberMsgs) });
      } catch (e) {
        this.note(`group members: ${errText(e)}`);
      }
    }
    const anyConfig = keyMsgs.length > 0 || infoMsgs.length > 0 || memberMsgs.length > 0;
    if (anyConfig) this.dumpAll(g);
    const state = this.gc(g, 'state');
    let changed = false;
    for (const r of state.members) if (str(r.name).trim() && r.id !== acc.id && !this.names.has(r.id)) this.names.set(r.id, r.name);
    const c = this.chatOrNew(g.id);
    if (state.name && c.name !== state.name) {
      c.name = state.name;
      this.names.set(g.id, state.name);
      changed = true;
    }
    const secs = Math.max(0, Math.min(2 ** 31 - 1, Number(state.expiry) || 0));
    if (c.expireSecs !== secs) {
      c.expireSecs = secs;
      c.expireType = secs > 0 ? 2 : 0;
    }
    if (changed) this.emitChat(g.id);
    if (keyMsgs.length || memberMsgs.length) this.emit({ type: 'members', thread: this.keyOf(g.id) });
    if (state.destroyed || (state.members.length > 0 && !state.members.some((r) => r.id === acc.id)) || (await this.kicked(g))) {
      this.removedFrom(g, state.destroyed === true);
      return;
    }
    const msgs = await this.groupRetrieve(g, NS.GROUP_MESSAGES);
    for (const m of msgs) {
      const hash = str(m?.hash);
      if (!this.remember(hash)) continue;
      try {
        const env = this.lib.call('decodeGroup', { data: str(m?.data), sk: acc.edSecret, group: g.id.slice(2), keys: this.gc(g, 'state').keys });
        this.handle(decode('Content', Buffer.from(env.content, 'base64')), this.senderOf(env.sender), Number(env.ts), g.id, hash);
      } catch (e) {
        this.note(`group message: ${errText(e)}`);
      }
    }
    if (anyConfig || msgs.length) this.save();
  }

  removedFrom(g, destroyed) {
    if (g.gone) return;
    g.gone = true;
    const now = this.net.now();
    this.addMessage(g.id, this.newMsg(`ss:${now}:${g.id}`, g.id, destroyed ? '⛔ Η ομάδα διαλύθηκε.' : '⛔ Δεν είσαι πια μέλος αυτής της ομάδας.', now, false, [], null), true);
    this.save();
  }

  /** Whether an admin left word, in the group's "revoked" namespace, that we were removed. */
  async kicked(g) {
    if (g.admin) return false;
    const acc = this.me();
    const mine = Buffer.from(acc.id.slice(2), 'hex');
    let list = [];
    try {
      list = await this.groupRetrieve(g, NS.REVOKED);
    } catch {
      return false;
    }
    for (const m of list) {
      let d;
      try {
        // The admin wrote it with the group's key: its X25519 side, as Session's apps read it.
        const out = this.lib.call('multiDecrypt', { data: str(m?.data), sk: acc.edSecret, sender: this.lib.call('xFromEd', { pk: g.id.slice(2) }), domain: KICKED_DOMAIN });
        if (!out) continue;
        d = Buffer.from(out, 'base64');
      } catch {
        continue;
      }
      if (d.length < 33 || !d.subarray(0, 32).equals(mine)) continue;
      const text = d.subarray(32).toString('utf8');
      if (!/^-?\d+$/.test(text)) continue;
      if (Number(text) >= Number(this.gc(g, 'state').generation)) return true;
    }
    return false;
  }

  // ---- groups: answering and members ----

  /** Tells the group's admins we accepted, once; `force` answers again when an admin invites us anew. */
  async answerInvite(g, force = false) {
    if (g.answered && !force) return;
    if (this.gc(g, 'state').keys.length === 0) await this.pollGroup(g);
    const ts = this.net.now();
    const dm = { timestamp: ts, groupUpdateMessage: { inviteResponse: { isApproved: true } } };
    const profile = this.profile();
    if (profile) dm.profile = profile;
    await this.deliver(g.id, ts, { dataMessage: dm });
    g.answered = true;
    this.save();
  }

  /** Accepts a waiting invitation (our first message there does it). */
  async acceptGroup(id) {
    const g = this.groups.get(id);
    if (!g) return;
    if (g.gone) throw new Error('δεν είσαι πια μέλος αυτής της ομάδας');
    if (!g.accepted) {
      g.accepted = true;
      this.save();
    }
    await this.serial(g, () => this.answerInvite(g));
  }

  members(key) {
    const out = [];
    const id = this.idOf(key);
    if (!id) return out;
    const g = this.groups.get(id);
    if (!g) return out;
    const acc = this.me();
    for (const r of this.gc(g, 'state').members) {
      const pid = r.id;
      const st = r.status;
      const waiting = st === ST.INVITE_SENT || st === ST.INVITE_NOT_SENT || st === ST.INVITE_SENDING || st === ST.INVITE_UNKNOWN;
      const failed = st === ST.INVITE_FAILED;
      const shown = pid === acc.id ? this.myName : str(r.name).trim() ? r.name : this.nameOf(pid);
      const note = failed ? ' · η πρόσκληση δεν στάλθηκε' : waiting && pid !== acc.id ? ' · προσκλήθηκε' : '';
      out.push({
        id: this.keyOf(pid),
        name: shown + note,
        admin: r.admin === true,
        me: pid === acc.id,
        // The same without the Greek note, for a host app that says it in its own words.
        person: shown,
        invited: waiting && pid !== acc.id,
        inviteFailed: failed,
      });
    }
    return out;
  }

  // ---- groups: as an admin ----

  /** Signs a swarm request for a group: with the group's own key as admin, else with our member key. */
  authInto(g, text, p) {
    const msg = Buffer.isBuffer(text) ? text : Buffer.from(text, 'utf8');
    if (g.admin) {
      p.signature = this.sign(g.admin, msg);
    } else {
      const a = this.gc(g, 'subSign', { msg: b64(msg), auth: g.auth.toString('hex') });
      p.subaccount = a.subaccount;
      p.subaccount_sig = a.subaccount_sig;
      p.signature = a.signature;
    }
  }

  /** Stores one message (base64) in a namespace of the group's swarm; the hash and time it got. */
  async storeIn(g, ns, data, ttl) {
    const now = this.net.now();
    const p = { pubkey: g.id, namespace: ns, data, ttl, timestamp: now, sig_timestamp: now };
    this.authInto(g, `store${ns}${now}`, p);
    const r = await this.net.toSwarm(g.id, 'store', p);
    const t = Number(r?.t);
    return [str(r?.hash), t > 0 ? t : now];
  }

  async adminCall(g, method, tokens) {
    const now = this.net.now();
    const p = { pubkey: g.id, timestamp: now, [method === 'revoke_subaccount' ? 'revoke' : 'unrevoke']: tokens };
    this.authInto(g, Buffer.concat([Buffer.from(`${method}${now}`, 'utf8'), ...tokens.map((t) => Buffer.from(t, 'base64'))]), p);
    await this.net.toSwarm(g.id, method, p);
  }

  /** Sends what changed in the group's configs (keys first, then members and info) and confirms it; only admins can. */
  async pushConfigs(g) {
    if (!g.admin) return;
    const push = this.gc(g, 'push');
    const k = push.keys ? await this.storeIn(g, NS.GROUP_KEYS, push.keys, CONFIG_TTL) : null;
    const mHashes = [];
    if (push.members) for (const m of push.members.msgs) mHashes.push((await this.storeIn(g, NS.GROUP_MEMBERS, m, CONFIG_TTL))[0]);
    const iHashes = [];
    if (push.info) for (const m of push.info.msgs) iHashes.push((await this.storeIn(g, NS.GROUP_INFO, m, CONFIG_TTL))[0]);
    if (push.members) this.gc(g, 'confirm', { which: 'members', seq: push.members.seq, hashes: mHashes });
    if (push.info) this.gc(g, 'confirm', { which: 'info', seq: push.info.seq, hashes: iHashes });
    if (k) this.gc(g, 'loadPending', { hash: k[0], ts: k[1] });
    this.dumpAll(g);
    this.save();
    this.emit({ type: 'members', thread: this.keyOf(g.id) });
  }

  groupFor(key) {
    const id = this.idOf(key);
    if (!id) throw new Error('chat not found');
    const g = this.groups.get(id);
    if (!g) throw new Error('not a group');
    if (g.gone) throw new Error('δεν είσαι πια μέλος αυτής της ομάδας');
    return g;
  }

  adminOf(g) {
    if (!g.admin) throw new Error('μόνο οι διαχειριστές της ομάδας το κάνουν αυτό');
    return g.admin;
  }

  personOf(key) {
    const id = this.idOf(key);
    if (!id) throw new Error('person not found');
    if (!id.startsWith('05')) throw new Error('not a person');
    return id;
  }

  peopleOf(list) {
    const acc = this.me();
    const out = [];
    for (const v of list) {
      let id = null;
      if (typeof v === 'number' || (typeof v === 'string' && /^-?\d{1,19}$/.test(v))) id = this.idOf(v) ?? null;
      if (!id && typeof v === 'string' && SESSION_ID.test(v.toLowerCase())) id = v.toLowerCase();
      if (id && id.startsWith('05') && id !== acc.id && !out.includes(id)) out.push(id);
    }
    return out;
  }

  /** A change notice to the group, signed with the group's key so the apps believe it. */
  async notice(g, ts, update) {
    const dm = { timestamp: ts, groupUpdateMessage: update };
    const profile = this.profile();
    if (profile) dm.profile = profile;
    await this.deliver(g.id, ts, { dataMessage: dm });
    this.handle({ dataMessage: dm }, this.me().id, ts, g.id, '');
  }

  async memberNotice(g, type, ids) {
    const ts = this.net.now();
    const sig = Buffer.from(this.sign(this.adminOf(g), `MEMBER_CHANGE${type}${ts}`), 'base64');
    await this.notice(g, ts, { memberChangeMessage: { type, memberSessionIds: [...ids].sort(), adminSignature: sig } });
  }

  /** Invitations, one to each person's own swarm, with a member key made for them. */
  async sendInvites(g, ids) {
    const admin = this.adminOf(g);
    const failed = [];
    for (const pid of ids) {
      let ok = true;
      try {
        const name = this.gc(g, 'state').name;
        const auth = Buffer.from(this.gc(g, 'makeSub', { id: pid }), 'base64');
        const ts = this.net.now();
        const sig = Buffer.from(this.sign(admin, `INVITE${pid}${ts}`), 'base64');
        const dm = { timestamp: ts, groupUpdateMessage: { inviteMessage: { groupSessionId: g.id, name, memberAuthData: auth, adminSignature: sig } } };
        const profile = this.profile();
        if (profile) dm.profile = profile;
        await this.deliver(pid, ts, { dataMessage: dm });
      } catch (e) {
        ok = false;
        failed.push(pid);
        this.note(`invite: ${errText(e)}`);
      }
      const row = this.gc(g, 'state').members.find((r) => r.id === pid);
      if (row && row.status !== ST.INVITE_ACCEPTED && !this.adminOrPromoted(row)) this.gc(g, 'member', { id: pid, set: ok ? 'inviteSent' : 'inviteFailed' });
    }
    try {
      await this.pushConfigs(g);
    } catch (e) {
      this.note(`group push: ${errText(e)}`);
    }
    if (failed.length === ids.length && ids.length > 0) throw new Error('οι προσκλήσεις δεν στάλθηκαν');
  }

  /** A new group with us as its only admin and these people invited. */
  async createGroup(title, people) {
    const acc = this.me();
    const name = title.trim();
    if (!name) throw new Error('χρειάζεται όνομα');
    const ids = this.peopleOf(people);
    if (ids.length === 0) throw new Error('διάλεξε τουλάχιστον ένα άτομο');
    const pair = this.lib.call('edFromSeed', { seed: crypto.randomBytes(32).toString('hex') });
    const id = `03${pair.public}`;
    const g = this.newGroup(id, Buffer.alloc(0));
    g.admin = pair.secret;
    g.accepted = true;
    g.answered = true;
    const now = this.net.now();
    this.gc(g, 'setName', { name });
    this.gc(g, 'setCreated', { secs: Math.floor(now / 1000) });
    for (const pid of ids) {
      const n = this.names.get(pid);
      this.gc(g, 'member', { id: pid, ...(n ? { name: n } : {}), set: 'invited' });
    }
    this.gc(g, 'member', { id: acc.id, name: this.myName, set: 'promotionAccepted' });
    this.gc(g, 'rekey');
    await this.serial(g, () => this.pushConfigs(g));
    this.groups.set(id, g);
    this.names.set(id, name);
    const c = this.chatOrNew(id);
    c.name = name;
    c.lastMs = now;
    this.emitChat(id);
    this.save();
    await this.serial(g, async () => {
      await this.sendInvites(g, ids);
      await this.memberNotice(g, ENUMS.ADDED, ids).catch((e) => this.note(`group notice: ${errText(e)}`));
    });
    const key = this.keyOf(id);
    return { key, thread: key };
  }

  renameGroup(g, title) {
    return this.serial(g, async () => {
      const admin = this.adminOf(g);
      const name = title.trim();
      if (!name) throw new Error('χρειάζεται όνομα');
      this.gc(g, 'setName', { name });
      await this.pushConfigs(g);
      const c = this.chats.get(g.id);
      if (c) c.name = name;
      this.names.set(g.id, name);
      this.emitChat(g.id);
      const ts = this.net.now();
      const sig = Buffer.from(this.sign(admin, `INFO_CHANGE${ENUMS.NAME}${ts}`), 'base64');
      await this.notice(g, ts, { infoChangeMessage: { type: ENUMS.NAME, updatedName: name, adminSignature: sig } });
    });
  }

  addMembers(g, ids) {
    return this.serial(g, async () => {
      this.adminOf(g);
      if (ids.length === 0) throw new Error('κανένα άτομο');
      const rows = this.gc(g, 'state').members;
      for (const pid of ids) {
        const old = rows.find((r) => r.id === pid);
        const n = old ? undefined : this.names.get(pid);
        const keep = old && (old.status === ST.INVITE_ACCEPTED || this.adminOrPromoted(old));
        this.gc(g, 'member', { id: pid, ...(n ? { name: n } : {}), set: keep ? '' : 'invited' });
      }
      this.gc(g, 'rekey');
      const tokens = ids.map((pid) => this.gc(g, 'subToken', { id: pid }));
      // Someone removed earlier gets a working member key again.
      await this.adminCall(g, 'unrevoke_subaccount', tokens).catch((e) => this.note(`unrevoke: ${errText(e)}`));
      await this.pushConfigs(g);
      await this.sendInvites(g, ids);
      await this.memberNotice(g, ENUMS.ADDED, ids).catch((e) => this.note(`group notice: ${errText(e)}`));
    });
  }

  /**
   * Takes people out: their member keys revoked, word left for them in the group's "revoked"
   * namespace, then the members list and a new key without them.
   */
  async dropMembers(g, ids, notice) {
    const admin = this.adminOf(g);
    const tokens = ids.map((pid) => this.gc(g, 'subToken', { id: pid }));
    const generation = this.gc(g, 'state').generation;
    await this.adminCall(g, 'revoke_subaccount', tokens);
    try {
      const word = this.lib.call('multiEncrypt', {
        messages: ids.map((pid) => b64(Buffer.concat([Buffer.from(pid.slice(2), 'hex'), Buffer.from(String(generation), 'utf8')]))),
        recipients: ids.map((pid) => pid.slice(2)),
        sk: admin,
        domain: KICKED_DOMAIN,
      });
      await this.storeIn(g, NS.REVOKED, word, DAY14);
    } catch (e) {
      this.note(`kick word: ${errText(e)}`);
    }
    for (const pid of ids) this.gc(g, 'erase', { id: pid });
    this.gc(g, 'rekey');
    await this.pushConfigs(g);
    if (notice) await this.memberNotice(g, ENUMS.REMOVED, ids).catch((e) => this.note(`group notice: ${errText(e)}`));
  }

  removeMember(g, pid) {
    if (pid === this.me().id) throw new Error('για να φύγεις, «Αποχώρηση από την ομάδα»');
    return this.serial(g, () => this.dropMembers(g, [pid], true));
  }

  /** Makes someone an admin: they get the group's key seed in their own swarm. Session has no way back. */
  promote(g, pid, admin) {
    return this.serial(g, async () => {
      const key = this.adminOf(g);
      if (!admin) throw new Error('το Session δεν αφαιρεί διαχειριστές');
      const state = this.gc(g, 'state');
      if (!state.members.some((r) => r.id === pid)) throw new Error('δεν είναι μέλος');
      this.gc(g, 'member', { id: pid, set: 'promoted' });
      const ts = this.net.now();
      const dm = { timestamp: ts, groupUpdateMessage: { promoteMessage: { groupIdentitySeed: Buffer.from(key, 'hex').subarray(0, 32), name: state.name } } };
      const profile = this.profile();
      if (profile) dm.profile = profile;
      let failure = null;
      try {
        await this.deliver(pid, ts, { dataMessage: dm });
      } catch (e) {
        failure = e;
      }
      this.gc(g, 'member', { id: pid, set: failure ? 'promotionFailed' : 'promotionSent' });
      await this.pushConfigs(g);
      if (failure) throw failure;
      await this.memberNotice(g, ENUMS.PROMOTED, [pid]).catch((e) => this.note(`group notice: ${errText(e)}`));
    });
  }

  /**
   * Leaves: the members see it, and an admin takes us out of the list. The last admin cannot leave
   * (the group would have no one to manage it); they make someone else admin first.
   */
  leaveGroup(g) {
    return this.serial(g, async () => {
      const acc = this.me();
      if (g.admin) {
        const others = this.gc(g, 'state').members.filter((r) => r.admin === true && r.id !== acc.id).length;
        if (others === 0) throw new Error('είσαι ο μόνος διαχειριστής: κάνε πρώτα κάποιον άλλον διαχειριστή');
      }
      if (g.accepted) {
        for (const update of [{ memberLeftNotificationMessage: {} }, { memberLeftMessage: {} }]) {
          const ts = this.net.now();
          await this.deliver(g.id, ts, { dataMessage: { timestamp: ts, groupUpdateMessage: update } }).catch((e) => this.note(`leave: ${errText(e)}`));
        }
      }
      g.gone = true;
      const now = this.net.now();
      this.addMessage(g.id, this.newMsg(`ss:${now}:${acc.id}`, acc.id, '🚪 Αποχώρησες από την ομάδα.', now, true, [], null), false);
      this.save();
    });
  }

  setName(id, name) {
    const old = this.names.get(id);
    this.names.set(id, name);
    const c = this.chats.get(id);
    if (c) c.name = name;
    if (old !== name) {
      this.emitChat(id);
      this.save();
    }
  }

  nameOf(id) {
    return this.names.get(id) ?? short(id);
  }

  findMsg(id) {
    for (const c of this.chats.values()) {
      const m = c.messages.find((x) => x.id === id);
      if (m) return m;
    }
    return null;
  }

  addMessage(chatId, m, incoming) {
    const c = this.chatOrNew(chatId);
    if (this.gone.has(m.id) || c.messages.some((x) => x.id === m.id)) return;
    c.messages.push(m);
    c.messages.sort((a, b) => a.ms - b.ms);
    if (m.ms >= c.lastMs) {
      c.lastMs = m.ms;
      c.snippet = m.text || '📎';
    }
    if (incoming && isNew(m.ms, c.readMs)) {
      c.unread = true;
      if (!c.answered && !c.messages.some((x) => x.mine)) c.theyAsked = true;
    }
    this.emitChat(chatId);
    this.emitMessage(chatId, m);
    this.save();
  }

  emitChat(chatId) {
    const c = this.chats.get(chatId);
    if (!c) return;
    this.emit({
      type: 'thread',
      thread: {
        key: this.keyOf(c.id),
        name: c.name || this.names.get(c.id) || short(c.id),
        snippet: c.snippet,
        lastMs: c.lastMs,
        encrypted: true,
        group: isGroup(c.id),
        unread: c.unread,
        pinned: c.pinned,
        network: 'session',
      },
    });
  }

  /** Their receipt for messages of ours in the chat with them: the marks next to ours (#110). */
  takeReceipt(r, sender) {
    const mark = r.type === 1 ? 2 : 1; // READ = 1, DELIVERY = 0
    const chat = this.chats.get(sender);
    if (!chat) return;
    const mine = this.me().id;
    const ids = [];
    for (const ts of (Array.isArray(r.timestamp) ? r.timestamp : []).slice(0, 100)) {
      const m = chat.messages.find((x) => x.mine && x.id === `ss:${ts}:${mine}`);
      if (m && mark > m.mark) {
        m.mark = mark;
        ids.push(m.id);
      }
    }
    if (ids.length === 0) return;
    this.emit({ type: 'receipt', ids, mark: mark === 2 ? 'read' : 'got' });
    this.save();
  }

  emitMessage(chatId, m) {
    const poll = this.pollIn(m.text);
    if (poll) {
      this.emit({ type: 'poll', poll: this.pollKey(m.id), id: m.id, question: poll[0], options: poll[1].map((text, i) => ({ id: i + 1, text })) });
    }
    const o = {
      thread: this.keyOf(chatId),
      id: m.id,
      sender: this.keyOf(m.sender),
      name: m.mine ? '' : this.nameOf(m.sender),
      text: poll ? '' : m.text,
      ms: m.ms,
      mine: m.mine,
      encrypted: true,
    };
    if (m.atts.length > 0) o.attachments = m.atts;
    if (m.replyTo) o.replyTo = m.replyTo;
    if (m.expires > 0) {
      o.expiresIn = m.expires;
      o.expireFrom = m.expireFromRead ? 'read' : 'send';
    }
    if (m.mine && m.mark > 0) o.mark = m.mark === 2 ? 'read' : 'got';
    this.emit({ type: 'message', message: o });
    if (poll) this.emitVotes(m);
  }

  // ---- polls and pins ----

  /**
   * Session has no polls: a poll is a message official apps read as text (the question, then one
   * line per option starting 1️⃣, 2️⃣ …), and a vote is a reaction with that number. One vote each.
   */
  pollIn(text) {
    if (!text.startsWith('📊 ')) return null;
    const lines = text.split('\n');
    const opts = [];
    for (const l of lines.slice(1)) {
      const i = opts.length;
      if (i < KEYCAPS.length && l.startsWith(`${KEYCAPS[i]} `)) opts.push(l.slice(KEYCAPS[i].length + 1).trim());
      else if (!l.trim() || l.startsWith('↳')) continue;
      else return null;
    }
    return opts.length >= 2 ? [lines[0].slice('📊 '.length).trim(), opts] : null;
  }

  emitVotes(m) {
    const poll = this.pollIn(m.text);
    if (!poll) return;
    const n = poll[1].length;
    const votes = {};
    for (const [who, emoji] of m.reactions) {
      const i = KEYCAPS.indexOf(emoji);
      if (i >= 0 && i < n) votes[this.keyOf(who).toString()] = [i + 1];
    }
    this.emit({ type: 'pollState', poll: this.pollKey(m.id), votes });
  }

  createPoll(key, question, options) {
    const q = question.trim().replace(/\n/g, ' ');
    const opts = [...new Set(options.map((o) => str(o).trim().replace(/\n/g, ' ')).filter((o) => o))];
    if (!q || opts.length < 2) throw new Error('χρειάζονται ερώτηση και δύο επιλογές');
    if (opts.length > KEYCAPS.length) throw new Error(`έως ${KEYCAPS.length} επιλογές`);
    let text = `📊 ${q}`;
    opts.forEach((o, i) => {
      text += `\n${KEYCAPS[i]} ${o}`;
    });
    text += `\n↳ Ψήφισε με αντίδραση: ${KEYCAPS.slice(0, opts.length).join(' ')}`;
    return this.sendText(key, text, '');
  }

  async votePoll(poll, selected) {
    const id = this.pollIds.get(keyArg(poll).toString());
    if (!id) throw new Error('poll not found');
    const choice = selected.map(int).filter((x) => x >= 1 && x <= KEYCAPS.length).pop();
    const mine = this.findMsg(id)?.reactions.get(this.me().id);
    if (choice === undefined) {
      if (mine !== undefined && KEYCAPS.includes(mine)) await this.react(id, '');
    } else await this.react(id, KEYCAPS[choice - 1]);
    const m = this.findMsg(id);
    if (m) this.emitVotes(m);
  }

  /** Pins here only (Session has no pins), one per chat. */
  pin(id, on) {
    const chatId = this.chatOfMsg(id);
    const c = this.chats.get(chatId);
    if (c) c.pinned = on ? id : '';
    this.emit({ type: 'pinned', thread: this.keyOf(chatId), id: on ? id : '' });
    this.emitChat(chatId);
    this.save();
  }

  messages(key) {
    const chatId = this.idOf(key);
    if (!chatId) return 0;
    const c = this.chats.get(chatId);
    if (!c) return 0;
    const list = c.messages.slice(-300);
    for (const m of list) {
      this.emitMessage(chatId, m);
      for (const [who, emoji] of m.reactions) this.emit({ type: 'reaction', id: m.id, actor: this.keyOf(who), emoji });
    }
    return list.length;
  }

  // ---- attachments ----

  attJson(p, url) {
    const mime = str(p.contentType);
    const voice = ((p.flags ?? 0) & ENUMS.VOICE_MESSAGE) !== 0;
    const kind = mime.startsWith('image/') ? 'image' : mime.startsWith('video/') ? 'video' : mime.startsWith('audio/') ? 'audio' : 'file';
    return { kind, url, playUrl: url, mime, w: p.width ?? 0, h: p.height ?? 0, name: str(p.fileName), title: voice ? 'voice' : '' };
  }

  mediaStem(id) {
    return id.replace(/[^A-Za-z0-9]/g, '_');
  }

  /** Where a picture or file of a chat is kept, sealed (its type in its name, so the shell shows it as one). */
  mediaFile(id, i, mime) {
    return path.join(this.dir, 'media', `${this.mediaStem(id)}_${i}${MEDIA_EXT[str(mime).toLowerCase()] ?? ''}`);
  }

  keepMedia(file, plain) {
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    const tmp = `${file}.tmp`;
    fs.writeFileSync(tmp, sealFile(this.key, plain), { mode: 0o600 });
    fs.renameSync(tmp, file);
  }

  fetch(chatId, id, i, p) {
    const f = this.mediaFile(id, i, p.contentType);
    if (fs.existsSync(f)) {
      this.setAtt(chatId, id, i, p, f);
      return;
    }
    void (async () => {
      try {
        const url = str(p.url);
        const afterFile = url.includes('/file/') ? url.slice(url.indexOf('/file/') + 6) : url;
        const fileId = afterFile.split('#')[0].split('?')[0];
        const frag = url.includes('#') ? url.slice(url.indexOf('#') + 1) : '';
        const fragments = frag.split('&');
        const serverEd = fragments.find((x) => x.startsWith('p='))?.slice(2) || FILE_ED;
        const host = url.replace(/^[a-z]+:\/\//i, '').split('/')[0].split(':')[0];
        if (!/^[0-9a-f]{64}$/.test(serverEd) || !host || !fileId) throw new Error('not a file address');
        const { code, body } = await this.net.server(host, serverEd, 'GET', `/file/${fileId}`, null);
        if (code < 200 || code > 299) throw new Error(`file server ${code}`);
        const key = Buffer.from(p.key ?? []);
        let plain;
        if (fragments.includes('d') || fragments.includes('d=')) {
          plain = Buffer.from(await this.lib.callAsync('attDecrypt', { key: key.toString('hex'), data: b64(body) }), 'base64');
        } else {
          plain = legacyDecrypt(body, key, p.digest ? Buffer.from(p.digest) : null, p.size ?? 0);
        }
        // Its message went while it was on its way: nothing of it is kept.
        if (this.gone.has(id)) return;
        this.keepMedia(f, plain);
        this.setAtt(chatId, id, i, p, f);
      } catch (e) {
        this.note(`download: ${errText(e)}`);
      }
    })();
  }

  setAtt(chatId, id, i, p, f) {
    const m = this.findMsg(id);
    if (!m) return;
    if (i < m.atts.length) m.atts[i] = this.attJson(p, `file://${f}`);
    this.emitMessage(chatId, m);
    this.save();
  }

  async upload(bytes) {
    if (bytes.length > MOST_UPLOAD) throw new Error('Session takes files up to 10 MB');
    const acc = this.me();
    const enc = await this.lib.callAsync('attEncrypt', { seed: acc.edSecret.slice(0, 64), plain: b64(bytes) });
    const { code, body } = await this.net.server(FILE_HOST, FILE_ED, 'POST', '/file', Buffer.from(enc.data, 'base64'), {
      'Content-Disposition': 'attachment',
      'Content-Type': 'application/octet-stream',
    });
    if (code < 200 || code > 299) throw new Error(`file server ${code}`);
    const fileId = str(JSON.parse(body.toString('utf8'))?.id);
    if (!fileId) throw new Error('file server: no id');
    return [`http://${FILE_HOST}/file/${fileId}#d`, Buffer.from(enc.key, 'hex')];
  }

  // ---- sending ----

  profile() {
    return this.myName ? { displayName: this.myName } : null;
  }

  /** Encrypts a Content for one person (or a group) and stores it in their swarm; the seconds it lives (0 for ever). */
  async deliver(to, ts, content) {
    if (isGroup(to)) return this.deliverToGroup(to, ts, content);
    const acc = this.me();
    content.sigTimestamp = ts;
    let ttl = content.callMessage ? 5 * 60 * 1000 : DAY14;
    let expires = 0;
    const dm = content.dataMessage;
    if (dm && !dm.reaction && !dm.groupUpdateMessage) {
      const c = this.chats.get(to);
      const type = c?.expireType ?? 0;
      const secs = c?.expireSecs ?? 0;
      if (type !== 0 && secs > 0) {
        content.expirationType = type;
        content.expirationTimer = secs;
        expires = secs;
        if (type === 2) ttl = Math.min(ttl, secs * 1000);
      }
    }
    const payload = this.lib.call('encode1o1', { plain: b64(encode('Content', content)), sk: acc.edSecret, ts, to });
    await this.net.toSwarm(to, 'store', { pubkey: to, data: payload, ttl, timestamp: ts });
    return expires;
  }

  /** Encrypts a Content with a group's current key and stores it in the group's swarm. Disappearing follows the group's setting. */
  async deliverToGroup(to, ts, content) {
    const acc = this.me();
    const g = this.groups.get(to);
    if (!g) throw new Error('group not found');
    if (g.gone) throw new Error('δεν είσαι πια μέλος αυτής της ομάδας');
    content.sigTimestamp = ts;
    let ttl = DAY14;
    let expires = 0;
    const dm = content.dataMessage;
    if (dm && !dm.reaction && !dm.groupUpdateMessage) {
      const secs = this.chats.get(to)?.expireSecs ?? 0;
      if (secs > 0) {
        content.expirationType = ENUMS.DELETE_AFTER_SEND;
        content.expirationTimer = secs;
        expires = secs;
        ttl = Math.min(ttl, secs * 1000);
      }
    }
    if (this.gc(g, 'state').keys.length === 0) throw new Error('η ομάδα δεν έχει διαβαστεί ακόμα, δοκίμασε σε λίγο');
    const payload = this.lib.call('encodeGroup', { plain: b64(encode('Content', content)), sk: acc.edSecret, ts, group: g.id, encKey: this.gc(g, 'encKey') });
    await this.storeIn(g, NS.GROUP_MESSAGES, payload, ttl);
    return expires;
  }

  /** Our first answer to someone who wrote first also accepts their request. */
  async acceptIfAsked(to) {
    if (isGroup(to)) {
      await this.acceptGroup(to);
      return;
    }
    const c = this.chats.get(to);
    if (!c || !c.theyAsked || c.answered) return;
    const r = { isApproved: true };
    const profile = this.profile();
    if (profile) r.profile = profile;
    await this.deliver(to, this.net.now(), { messageRequestResponse: r });
    c.answered = true;
  }

  chatFor(key) {
    const id = this.idOf(key);
    if (!id) throw new Error('chat not found');
    return id;
  }

  quoteOf(replyTo) {
    if (!replyTo.startsWith('ss:')) return null;
    const rest = replyTo.slice(3);
    const at = rest.indexOf(':');
    const tsText = at < 0 ? rest : rest.slice(0, at);
    if (!/^-?\d+$/.test(tsText)) return null;
    const author = at < 0 ? '' : rest.slice(at + 1);
    return { id: Number(tsText), author, text: this.findMsg(replyTo)?.text ?? '' };
  }

  replyJson(replyTo) {
    const q = this.quoteOf(replyTo);
    if (!q) return null;
    return { id: replyTo, text: q.text, sender: this.keyOf(q.author), name: q.author === this.me().id ? '' : this.nameOf(q.author) };
  }

  async sendText(key, text, replyTo) {
    const to = this.chatFor(key);
    const ts = this.net.now();
    await this.acceptIfAsked(to);
    const dm = { body: text, timestamp: ts };
    const q = this.quoteOf(replyTo);
    if (q) dm.quote = q;
    const profile = this.profile();
    if (profile) dm.profile = profile;
    const expires = await this.deliver(to, ts, { dataMessage: dm });
    const id = `ss:${ts}:${this.me().id}`;
    const m = this.newMsg(id, this.me().id, text, ts, true, [], this.replyJson(replyTo));
    m.expires = expires;
    this.addMessage(to, m, false);
    return { id, ms: ts };
  }

  sendMedia(a) {
    const file = str(a.path);
    if (!file) throw new Error('no file');
    return this.sendBytes(a.thread, fs.readFileSync(file), {
      mime: str(a.mime),
      name: str(a.name) || path.basename(file),
      voice: a.voice === true || int(a.durationMs) > 0,
      w: int(a.w),
      h: int(a.h),
      caption: str(a.caption),
      replyTo: str(a.replyTo),
    });
  }

  async sendBytes(key, bytes, o) {
    const to = this.chatFor(key);
    const mime = o.mime || 'application/octet-stream';
    const voice = mime.startsWith('audio/') && o.voice;
    const [url, fileKey] = await this.upload(bytes);
    const ptr = { id: 0, contentType: mime, key: fileKey, size: bytes.length, fileName: o.name, url, width: o.w, height: o.h };
    if (voice) ptr.flags = ENUMS.VOICE_MESSAGE;
    if (o.caption) ptr.caption = o.caption;
    const ts = this.net.now();
    await this.acceptIfAsked(to);
    const dm = { timestamp: ts, attachments: [ptr] };
    if (o.caption) dm.body = o.caption;
    const q = this.quoteOf(o.replyTo);
    if (q) dm.quote = q;
    const profile = this.profile();
    if (profile) dm.profile = profile;
    const expires = await this.deliver(to, ts, { dataMessage: dm });
    const id = `ss:${ts}:${this.me().id}`;
    // Our own copy, kept here sealed, so the picture shows without downloading it again.
    const f = this.mediaFile(id, 0, mime);
    this.keepMedia(f, bytes);
    const m = this.newMsg(id, this.me().id, o.caption, ts, true, [this.attJson(ptr, `file://${f}`)], this.replyJson(o.replyTo));
    m.expires = expires;
    this.addMessage(to, m, false);
    return { id, ms: ts };
  }

  parts(id) {
    const rest = id.startsWith('ss:') ? id.slice(3) : id;
    const at = rest.indexOf(':');
    const tsText = at < 0 ? rest : rest.slice(0, at);
    if (!/^-?\d+$/.test(tsText)) throw new Error('bad id');
    return [Number(tsText), at < 0 ? rest : rest.slice(at + 1)];
  }

  chatOfMsg(id) {
    for (const c of this.chats.values()) if (c.messages.some((m) => m.id === id)) return c.id;
    throw new Error('message not found');
  }

  async react(id, emoji) {
    const [ts, author] = this.parts(id);
    const to = this.chatOfMsg(id);
    const me = this.me().id;
    const r = { id: ts, author, emoji: emoji || this.findMsg(id)?.reactions.get(me) || '', action: emoji ? ENUMS.REACT : ENUMS.REMOVE };
    const now = this.net.now();
    await this.deliver(to, now, { dataMessage: { timestamp: now, reaction: r } });
    const m = this.findMsg(id);
    if (m) {
      if (!emoji) m.reactions.delete(me);
      else m.reactions.set(me, emoji);
    }
    this.save();
    return true;
  }

  async unsend(id) {
    const [ts, author] = this.parts(id);
    if (author !== this.me().id) throw new Error('only your own messages');
    const to = this.chatOfMsg(id);
    await this.deliver(to, this.net.now(), { unsendRequest: { timestamp: ts, author } });
    return this.deleteForMe(id);
  }

  deleteForMe(id) {
    const chatId = this.chatOfMsg(id);
    const c = this.chats.get(chatId);
    if (c) c.messages = c.messages.filter((m) => m.id !== id);
    this.forget(id);
    this.dropMedia(id);
    this.emit({ type: 'deleted', thread: this.keyOf(chatId), id, forMe: true });
    this.save();
    return true;
  }

  /** Deletes the pictures and files kept for a message: they go with it, however it went. */
  dropMedia(id) {
    const media = path.join(this.dir, 'media');
    const stem = `${this.mediaStem(id)}_`;
    try {
      for (const name of fs.readdirSync(media)) if (name.startsWith(stem)) fs.rmSync(path.join(media, name), { force: true });
    } catch {
      // No media.
    }
  }

  /** The bytes of a picture or file kept here (sealed), to send again. */
  keptBytes(file) {
    const resolved = path.resolve(file);
    if (path.dirname(resolved) !== path.resolve(this.dir, 'media')) throw new Error('not a file of Session');
    const plain = openWhole(this.key, fs.readFileSync(resolved));
    if (!plain) throw new Error('the file does not open');
    return plain;
  }

  async forward(id, to) {
    const m = this.findMsg(id);
    if (!m) throw new Error('message not found');
    let sent = 0;
    for (const v of to) {
      const key = keyArg(v);
      if (!this.isKey(key)) continue;
      const local = m.atts.find((x) => str(x?.url).startsWith('file://'));
      if (local) {
        await this.sendBytes(key, this.keptBytes(str(local.url).slice('file://'.length)), {
          mime: str(local.mime),
          name: str(local.name),
          voice: false,
          w: int(local.w),
          h: int(local.h),
          caption: m.text,
          replyTo: '',
        });
        sent++;
      } else if (m.text) {
        await this.sendText(key, m.text, '');
        sent++;
      }
    }
    if (sent === 0) throw new Error('nothing to forward to these chats');
    return true;
  }

  forget(id) {
    this.gone.add(id);
    while (this.gone.size > KEEP_SEEN) this.gone.delete(this.gone.values().next().value);
  }

  /** The chat read up to its newest message of theirs. */
  read(c) {
    c.unread = false;
    c.readMs = Math.max(c.readMs, ...c.messages.filter((m) => !m.mine).map((m) => m.ms), 0);
  }

  // A read is written at once, not 2 s later: closed before that, the chat came back unread.
  markRead(key) {
    const chatId = this.idOf(key);
    if (!chatId) return;
    const c = this.chats.get(chatId);
    if (c) this.read(c);
    this.emitChat(chatId);
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.saveNow();
  }

  markAll() {
    const ids = [];
    for (const c of this.chats.values()) {
      if (!c.unread) continue;
      this.read(c);
      ids.push(c.id);
    }
    for (const id of ids) this.emitChat(id);
    clearTimeout(this.saveTimer);
    this.saveTimer = null;
    this.saveNow();
  }

  contacts() {
    const out = [];
    for (const c of this.chats.values()) {
      if (!isGroup(c.id)) out.push({ id: this.keyOf(c.id), name: c.name || this.names.get(c.id) || short(c.id), network: 'session' });
    }
    return out;
  }

  /** A Session ID (66 hex characters starting 05) or an ONS name. */
  async search(query) {
    const q = query.trim().toLowerCase();
    const out = [];
    for (const c of this.chats.values()) {
      if (isGroup(c.id)) continue;
      const n = c.name || this.names.get(c.id) || '';
      if (n.toLowerCase().includes(q) || c.id.startsWith(q)) out.push({ id: this.keyOf(c.id), name: n || short(c.id), network: 'session' });
    }
    if (SESSION_ID.test(q)) {
      const k = this.keyOf(q);
      if (!out.some((o) => o.id === k)) out.push({ id: k, name: this.nameOf(q), network: 'session' });
    } else if (q.length >= 3 && q.length <= 64 && /^[a-z0-9_-]+$/.test(q)) {
      let id = null;
      try {
        id = await this.ons(q);
      } catch {
        id = null;
      }
      if (id) {
        if (!this.names.has(id)) this.names.set(id, q);
        out.push({ id: this.keyOf(id), name: q, network: 'session' });
      }
    }
    return out;
  }

  /** The Session ID a name (ONS) stands for, or null. Three different nodes are asked and all three
   *  must give the same ID, as on Android (Session.kt) and in Session's own apps: the answer is
   *  encrypted with a key made from the name alone, so one node by itself could answer with an ID
   *  of its own. */
  async ons(name) {
    const hash = this.lib.call('hash32', { data: b64(Buffer.from(name, 'utf8')) });
    const asked = await this.net.someNodes(ONS_NODES);
    if (asked.length < ONS_NODES) return null;
    let id = null;
    for (const node of asked) {
      const said = await this.onsOf(node, name, hash).catch(() => null);
      if (!said || (id && said !== id)) return null;
      id = said;
    }
    return id;
  }

  /** What one node says a name stands for. */
  async onsOf(node, name, hash) {
    const r = await this.net.rpc(node, 'oxend_request', { endpoint: 'ons_resolve', params: { type: 0, name_hash: hash } });
    const res = r?.result;
    const value = str(res?.encrypted_value);
    if (!value) return null;
    const id = this.lib.call('ons', { name, cipher: value, nonce: str(res?.nonce) });
    return typeof id === 'string' && id.startsWith('05') ? id : null;
  }

  startChat(a) {
    let key = keyArg(a.person);
    if (key === 0n) key = keyArg(a.id);
    let id = key !== 0n ? this.idOf(key) : undefined;
    if (!id) {
      const given = str(a.id).toLowerCase();
      if (SESSION_ID.test(given)) id = given;
    }
    if (!id) throw new Error('person not found');
    const name = str(a.name);
    if (name && !name.includes('…') && !this.names.has(id)) this.names.set(id, name);
    if (!this.chats.has(id)) {
      const c = this.chatOrNew(id);
      c.lastMs = this.net.now();
    }
    this.emitChat(id);
    this.save();
    const k = this.keyOf(id);
    return { key: k, thread: k };
  }
}

/** The older attachments: AES-CBC with HMAC-SHA256 (Signal's), then padding cut to the real size. */
function legacyDecrypt(data, key, digestBytes, size) {
  if (key.length !== 64 || data.length <= 16 + 32) throw new Error('not an attachment');
  if (digestBytes && digestBytes.length) {
    const d = crypto.createHash('sha256').update(data).digest();
    if (d.length !== digestBytes.length || !crypto.timingSafeEqual(d, digestBytes)) throw new Error('digest');
  }
  const body = data.subarray(0, data.length - 32);
  const mac = crypto.createHmac('sha256', key.subarray(32, 64)).update(body).digest();
  if (!crypto.timingSafeEqual(mac, data.subarray(data.length - 32))) throw new Error('mac');
  const d = crypto.createDecipheriv('aes-256-cbc', key.subarray(0, 32), body.subarray(0, 16));
  const plain = Buffer.concat([d.update(body.subarray(16)), d.final()]);
  return size > 0 && size <= plain.length ? plain.subarray(0, size) : plain;
}

module.exports = { SessionEngine, keyArg, legacyDecrypt, readArgs, toJson };
