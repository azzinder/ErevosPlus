// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Messenger, Signal and Session in Erevos+ (docs/editions.md): what their engines (messenger/,
// modules/erevos-messenger) tell, kept as one state per service. Pure, so the checks can run it;
// lib/messenger-store.ts holds the state and speaks to the engines.
//
// Their keys are 64-bit: Messenger's are positive and longer than JavaScript's numbers hold,
// Signal's lie between -2^62 and 0, Session's below -2^62. So every key is kept as its decimal
// text (`readJson` quotes long numbers before parsing), and sent back as text, which the engines
// read as numbers again (org.json's optLong takes text too).

export type MsgService = 'messenger' | 'signal' | 'session';

/** The three services, in the order the modules and the home screen show them. */
export const MSG_SERVICES: readonly MsgService[] = ['messenger', 'signal', 'session'];

/** Each service's own name; the same in every language. */
export const SERVICE_NAMES: Record<MsgService, string> = { messenger: 'Messenger', signal: 'Signal', session: 'Session' };

export type MsgThread = {
  key: string;
  name: string;
  snippet: string;
  lastMs: number;
  encrypted: boolean;
  group: boolean;
  unread: boolean;
  pinned: string;
  /** Signal: a chat a backup brought back that Signal no longer has (#68), to read only. */
  readOnly?: boolean;
  /** Messenger: how far the others got and read our messages (Meta's watermarks, ms; #110). */
  othersGot?: number;
  othersRead?: number;
};

export type MsgAttachment = {
  kind: string;
  url: string;
  playUrl: string;
  mime: string;
  w: number;
  h: number;
  name: string;
  title: string;
  link: string;
  /** Signal: a file of a message a backup brought back, that the backup did not hold (#68). */
  missing?: boolean;
};

export type MsgQuote = { id: string; text: string; sender: string; name: string };

export type MsgMessage = {
  id: string;
  thread: string;
  sender: string;
  name: string;
  text: string;
  ms: number;
  mine: boolean;
  encrypted: boolean;
  forwarded: boolean;
  edited: boolean;
  attachments: MsgAttachment[];
  replyTo: MsgQuote | null;
  /** Person key → emoji. */
  reactions: Record<string, string>;
  /** Signal, Session: it disappears, this many seconds after it was sent or read. Left out of Export chat. */
  expiresIn?: number;
  /** From when its time counts: as it was sent (ours), or as it was read here (theirs). */
  expireFrom?: 'send' | 'read';
  /** Ours, from the others' receipts: they got it (✓✓) or read it (✓✓✓) (#110). */
  mark?: MsgMark;
};

export type MsgMark = 'got' | 'read';

const MARK_RANK: Record<MsgMark, number> = { got: 1, read: 2 };

/** The further of two marks. */
export function furtherMark(a: MsgMark | undefined, b: MsgMark | undefined): MsgMark | undefined {
  if (!a) return b;
  if (!b) return a;
  return MARK_RANK[b] > MARK_RANK[a] ? b : a;
}

function markOfRaw(v: unknown): MsgMark | undefined {
  return v === 'got' || v === 'read' ? v : undefined;
}

/**
 * How far one of our messages went (#110): 'sent' (✓), 'got' (✓✓), 'read' (✓✓✓); its own receipts
 * (Signal, Session, Messenger's encrypted chats) or the chat's watermarks (Messenger). Null for
 * theirs. In a group it counts once anyone there got or read it.
 */
export function markOf(m: MsgMessage, chat?: MsgThread | null): 'sent' | MsgMark | null {
  if (!m.mine) return null;
  let mark = m.mark;
  if (chat?.othersRead && m.ms <= chat.othersRead) mark = furtherMark(mark, 'read');
  else if (chat?.othersGot && m.ms <= chat.othersGot) mark = furtherMark(mark, 'got');
  return mark ?? 'sent';
}

/** The ticks of a mark: ✓ sent, ✓✓ got, ✓✓✓ read. */
export function marksText(mark: 'sent' | MsgMark | null): string {
  return mark === 'read' ? '✓✓✓' : mark === 'got' ? '✓✓' : mark === 'sent' ? '✓' : '';
}

export type MsgState = {
  /** The engine is signed in. */
  signedIn: boolean;
  /** Connected now. */
  connected: boolean;
  /** The engine's own word on its connection, or the last error. */
  status: string;
  /** Sign in again: the engine said its session is gone. */
  signInAgain: boolean;
  /** Messenger: how Meta refused the sign-in, one of REFUSALS, for the log for testing. */
  refused?: string;
  /** Signal, while linking to another phone: the address its QR code shows; or why linking failed. */
  linkUrl: string;
  linkError: string;
  threads: Record<string, MsgThread>;
  /** Each chat's messages, oldest first. */
  messages: Record<string, MsgMessage[]>;
  /** Signal: the chats a backup brought back are of another account than the one here (#68). */
  keptOther?: boolean;
  /** Messenger: watermarks that came before their chat did, taken when it comes (#110). */
  seenEarly?: Record<string, { got: number; read: number }>;
};

export const emptyMsgState = (): MsgState => ({ signedIn: false, connected: false, status: '', signInAgain: false, linkUrl: '', linkError: '', threads: {}, messages: {} });

/**
 * JSON with every integer of 16 digits or more, outside strings, read as its text: a 64-bit key
 * stays whole. Shorter numbers (times in ms have 13 digits) stay numbers.
 */
export function readJson(text: string): unknown {
  let out = '';
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === '"') {
      let j = i + 1;
      while (j < text.length && text[j] !== '"') j += text[j] === '\\' ? 2 : 1;
      out += text.slice(i, j + 1);
      i = j + 1;
    } else if (c === '-' || (c >= '0' && c <= '9')) {
      const m = /^-?\d+(\.\d+)?([eE][+-]?\d+)?/.exec(text.slice(i));
      const n = m ? m[0] : c;
      out += !m || m[1] || m[2] || n.replace('-', '').length < 16 ? n : `"${n}"`;
      i += n.length;
    } else {
      out += c;
      i += 1;
    }
  }
  return JSON.parse(out);
}

const str = (v: unknown): string => (typeof v === 'string' ? v : typeof v === 'number' && Number.isFinite(v) ? String(v) : '');
const num = (v: unknown): number => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && /^-?\d+$/.test(v) ? Number(v) : 0);
const bool = (v: unknown): boolean => v === true;
const obj = (v: unknown): Record<string, unknown> => (v && typeof v === 'object' && !Array.isArray(v) ? (v as Record<string, unknown>) : {});

/** The service a chat or person key belongs to, by its range (messenger/README.md). */
export function serviceOfKey(key: string): MsgService {
  if (!key.startsWith('-')) return 'messenger';
  // -2^62 = -4611686018427387904: below it is Session's.
  const digits = key.slice(1);
  const limit = '4611686018427387904';
  const below = digits.length > limit.length || (digits.length === limit.length && digits > limit);
  return below ? 'session' : 'signal';
}

/**
 * Keeps read the chats marked read here (lib/messenger-store.ts msgReadChat) up to `readTo`, each
 * chat's last message then: an engine sends a chat's messages again (as it opens, or reconnects),
 * and its account may say the chat is unread until the service has heard it was read. Only a
 * message after that mark makes a chat unread again.
 */
export function keepRead(before: MsgState, next: MsgState, readTo: ReadonlyMap<string, number>): MsgState {
  if (next === before || readTo.size === 0) return next;
  let threads: Record<string, MsgThread> | null = null;
  for (const [key, t] of Object.entries(next.threads)) {
    const mark = readTo.get(key);
    if (!t.unread || mark === undefined || before.threads[key]?.unread || t.lastMs > mark) continue;
    threads ??= { ...next.threads };
    threads[key] = { ...t, unread: false };
  }
  return threads ? { ...next, threads } : next;
}

/** How far before the engine's start a message still counts as new: the phone's clock may run ahead of the service's. */
export const START_SLACK_MS = 60_000;

/**
 * Whether a message from someone else, not in memory yet, counts as new in its chat: not at or
 * before the chat's read mark here (`readTo`), not from before the engine's start (what a reconnect
 * or an opening chat fetches again; a minute's slack for the clocks), and not older than the newest
 * one already counted in the chat (`countedTo`). Never by the chat's own last time, which an engine
 * may move to this very message before sending it.
 */
export function countsAsNew(ms: number | null, readTo: number | undefined, countedTo: number | undefined, startedAt: number): boolean {
  if (ms === null) return true;
  if (readTo !== undefined && ms <= readTo) return false;
  if (ms < startedAt - START_SLACK_MS) return false;
  return countedTo === undefined || ms >= countedTo;
}

function thread(raw: Record<string, unknown>, before?: MsgThread): MsgThread {
  return {
    key: str(raw.key),
    name: str(raw.name) || before?.name || '',
    snippet: str(raw.snippet),
    lastMs: num(raw.lastMs) || before?.lastMs || 0,
    encrypted: bool(raw.encrypted),
    group: bool(raw.group),
    unread: bool(raw.unread),
    pinned: raw.pinned === undefined ? (before?.pinned ?? '') : str(raw.pinned),
    ...(bool(raw.readOnly) ? { readOnly: true } : {}),
    ...(before?.othersGot ? { othersGot: before.othersGot } : {}),
    ...(before?.othersRead ? { othersRead: before.othersRead } : {}),
  };
}

function attachments(v: unknown): MsgAttachment[] {
  if (!Array.isArray(v)) return [];
  return v.map((a) => {
    const o = obj(a);
    return { kind: str(o.kind), url: str(o.url), playUrl: str(o.playUrl), mime: str(o.mime), w: num(o.w), h: num(o.h), name: str(o.name), title: str(o.title), link: str(o.link), ...(bool(o.missing) ? { missing: true } : {}) };
  });
}

function message(raw: Record<string, unknown>, before?: MsgMessage): MsgMessage {
  const reply = raw.replyTo ? obj(raw.replyTo) : null;
  return {
    id: str(raw.id),
    thread: str(raw.thread),
    sender: str(raw.sender),
    name: str(raw.name),
    text: str(raw.text),
    ms: num(raw.ms),
    mine: bool(raw.mine),
    encrypted: bool(raw.encrypted),
    forwarded: bool(raw.forwarded),
    edited: bool(raw.edited),
    attachments: attachments(raw.attachments),
    replyTo: reply ? { id: str(reply.id), text: str(reply.text), sender: str(reply.sender), name: str(reply.name) } : null,
    reactions: before?.reactions ?? {},
    ...(num(raw.expiresIn) > 0 ? { expiresIn: num(raw.expiresIn), expireFrom: raw.expireFrom === 'read' && !bool(raw.mine) ? ('read' as const) : ('send' as const) } : {}),
    ...(bool(raw.mine) && furtherMark(before?.mark, markOfRaw(raw.mark)) ? { mark: furtherMark(before?.mark, markOfRaw(raw.mark)) } : {}),
  };
}

/** Most messages kept in memory per chat; older ones the engine gives again when asked. */
export const KEEP_MESSAGES = 400;

function withMessages(state: MsgState, key: string, list: MsgMessage[]): MsgState {
  return { ...state, messages: { ...state.messages, [key]: list.length > KEEP_MESSAGES ? list.slice(-KEEP_MESSAGES) : list } };
}

/**
 * Whether an edit or a removal may change the message kept here. Messenger's engine checks that
 * itself for an encrypted message it has seen since it started; one from before that it cannot
 * judge, and sends the event `unchecked`, with the chat and who sent it (messenger/core/actions.go
 * changeOf). Then only the message's own writer, in its own chat, changes it: a contact with a
 * changed client does not reword or remove what is not theirs.
 */
function mayChange(m: MsgMessage, e: Record<string, unknown>): boolean {
  if (!bool(e.unchecked)) return true;
  const by = str(e.by);
  return by !== '' && m.sender === by && m.thread === str(e.thread);
}

function editMessage(state: MsgState, id: string, edit: (m: MsgMessage) => MsgMessage | null): MsgState {
  for (const [key, list] of Object.entries(state.messages)) {
    const i = list.findIndex((m) => m.id === id);
    if (i < 0) continue;
    const next = edit(list[i]);
    const copy = [...list];
    if (next) copy[i] = next;
    else copy.splice(i, 1);
    return withMessages(state, key, copy);
  }
  return state;
}

/** The engines' own words for «connected» (Signal's engine.rs, Session.kt, desktop/session/engine.js). */
const CONNECTED_WORDS = new Set(['συνδέθηκε', 'connected']);
/** The engines' own words for «reconnecting» (the same engines, and Messenger's App.kt). */
const RECONNECTING_WORDS = new Set(['επανασύνδεση', 'επανασύνδεση…', 'reconnecting']);
/** A status that says the engine is reconnecting: the screens show it as t('Reconnecting…'), in the app's language. */
export const RECONNECTING = 'Reconnecting…';

/** How Meta refuses a sign-in, in the engine's words (messenger/core/engine.go refusal). */
const REFUSALS = new Set(['challenge', 'checkpoint', 'consent', 'suspended', 'no-user', 'login-page', 'session-ended', 'socket', 'encrypted']);

/** The state after one of the engine's events (messenger/docs/api.md). Unknown events change nothing. */
export function applyEvent(state: MsgState, event: unknown, fresh: (key: string, ms: number | null) => boolean = () => true): MsgState {
  const e = obj(event);
  switch (e.type) {
    case 'connected':
      return { ...state, signedIn: true, connected: true, signInAgain: false, refused: undefined, status: '' };
    case 'disconnected':
      return { ...state, connected: false };
    case 'status': {
      // Signal's and Session's engines say they connected as a status word, not as a problem: no
      // card for it.
      const status = str(e.status);
      if (CONNECTED_WORDS.has(status)) return { ...state, connected: true, status: '' };
      if (RECONNECTING_WORDS.has(status)) return { ...state, status: RECONNECTING };
      return { ...state, status };
    }
    case 'signalLink':
      return { ...state, linkUrl: str(e.url), linkError: '' };
    case 'signalLinked':
      return { ...state, signedIn: true, signInAgain: false, linkUrl: '', linkError: '' };
    case 'keptOther':
      return state.keptOther ? state : { ...state, keptOther: true };
    case 'signalLinkFailed':
      return { ...state, linkUrl: '', linkError: str(e.error) };
    case 'fatal':
      return { ...state, refused: bool(e.signIn) ? (REFUSALS.has(str(e.why)) ? str(e.why) : 'other') : undefined, connected: false, status: str(e.error), signInAgain: bool(e.signIn), signedIn: bool(e.signIn) ? false : state.signedIn };
    case 'thread': {
      const raw = obj(e.thread);
      const key = str(raw.key);
      if (!key) return state;
      const early = state.seenEarly?.[key];
      if (early) {
        const seenEarly = { ...state.seenEarly };
        delete seenEarly[key];
        const t = thread(raw, state.threads[key]);
        const withSeen = { ...t, othersGot: Math.max(t.othersGot ?? 0, early.got), othersRead: Math.max(t.othersRead ?? 0, early.read) };
        return { ...state, signedIn: true, seenEarly, threads: { ...state.threads, [key]: withSeen } };
      }
      return { ...state, signedIn: true, threads: { ...state.threads, [key]: thread(raw, state.threads[key]) } };
    }
    case 'threadGone': {
      const key = str(e.key);
      if (!state.threads[key]) return state;
      const threads = { ...state.threads };
      delete threads[key];
      return { ...state, threads };
    }
    case 'message': {
      const raw = obj(e.message);
      const key = str(raw.thread);
      const id = str(raw.id);
      if (!key || !id) return state;
      const list = state.messages[key] ?? [];
      const at = list.findIndex((m) => m.id === id);
      const m = message(raw, at >= 0 ? list[at] : undefined);
      let next: MsgMessage[];
      if (at >= 0) {
        // Sent again when its attachments came: replaced, not added.
        next = [...list];
        next[at] = m;
      } else {
        next = [...list, m];
        if (list.length && list[list.length - 1].ms > m.ms) next.sort((a, b) => a.ms - b.ms);
      }
      const t = state.threads[key];
      // Only a message new here makes its chat unread (`fresh`, lib/messenger-store.ts): an engine
      // sends each chat's last message again as it starts, and a message again when its attachments
      // come, and none of those is new. Whether the chat was unread before that its account says.
      const came = !m.mine && at < 0 && fresh(key, typeof raw.ms === 'number' ? raw.ms : null);
      const threads = t && m.ms >= t.lastMs ? { ...state.threads, [key]: { ...t, lastMs: m.ms, snippet: m.text || t.snippet, unread: t.unread || came } } : state.threads;
      return withMessages({ ...state, threads }, key, next);
    }
    case 'reaction': {
      // Ours is kept as 'me', so the menu knows which one is ours.
      const actor = bool(e.mine) ? 'me' : str(e.actor);
      return editMessage(state, str(e.id), (m) => {
        const reactions = { ...m.reactions };
        if (str(e.emoji)) reactions[actor] = str(e.emoji);
        else delete reactions[actor];
        return { ...m, reactions };
      });
    }
    case 'deleted':
      return editMessage(state, str(e.id), (m) => (mayChange(m, e) ? null : m));
    case 'edited':
      return editMessage(state, str(e.id), (m) => (mayChange(m, e) ? { ...m, text: str(e.text), edited: true } : m));
    case 'receipt': {
      // The others got or read messages of ours (#110).
      const mark = markOfRaw(e.mark);
      const ids = Array.isArray(e.ids) ? e.ids.map(str).filter(Boolean) : [];
      if (!mark) return state;
      return ids.reduce((s, id) => editMessage(s, id, (m) => (m.mine ? { ...m, mark: furtherMark(m.mark, mark) } : m)), state);
    }
    case 'seen': {
      // Messenger: how far someone else in the chat got and read ours; the furthest counts.
      const key = str(e.thread);
      const t = state.threads[key];
      if (!key) return state;
      if (!t) {
        const was = state.seenEarly?.[key] ?? { got: 0, read: 0 };
        return { ...state, seenEarly: { ...state.seenEarly, [key]: { got: Math.max(was.got, num(e.got), num(e.read)), read: Math.max(was.read, num(e.read)) } } };
      }
      const othersGot = Math.max(t.othersGot ?? 0, num(e.got), num(e.read));
      const othersRead = Math.max(t.othersRead ?? 0, num(e.read));
      if (othersGot === (t.othersGot ?? 0) && othersRead === (t.othersRead ?? 0)) return state;
      return { ...state, threads: { ...state.threads, [key]: { ...t, othersGot, othersRead } } };
    }
    case 'pinned': {
      const key = str(e.thread);
      const t = state.threads[key];
      return t ? { ...state, threads: { ...state.threads, [key]: { ...t, pinned: str(e.id) } } } : state;
    }
    default:
      return state;
  }
}

/** The chats, newest first. */
/**
 * Whether a message that disappears (Signal, Session) is past its time at `now`: `expiresIn`
 * seconds after it was sent, or, for one of theirs that counts from reading, after it was read
 * here (`readAt`, undefined while it is not read: then it stays).
 */
export function expired(m: Pick<MsgMessage, 'ms' | 'expiresIn' | 'expireFrom'>, readAt: number | undefined, now: number): boolean {
  if (!m.expiresIn) return false;
  const from = m.expireFrom === 'read' ? readAt : m.ms;
  return from !== undefined && now >= from + m.expiresIn * 1000;
}

export function threadList(state: MsgState): MsgThread[] {
  return Object.values(state.threads).sort((a, b) => b.lastMs - a.lastMs);
}

/** A call's answer (`{"ok": …}` or `{"error": "…"}`) as its value; an error is thrown. */
export function answerOf<T = unknown>(text: string): T {
  const a = obj(readJson(text));
  if (typeof a.error === 'string' && a.error) throw new Error(a.error);
  return a.ok as T;
}
