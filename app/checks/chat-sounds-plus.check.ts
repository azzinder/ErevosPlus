// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// How the calls of Erevos+'s own networks ring (#274): a Telegram or a Signal call with its chat's own
// ringtone for voice or for video (lib/network-ring.ts), once however often it is told of, and no
// longer than it rings; a Telegram call to a closed hidden place with no name, until it is gone or
// its hidden chats open to answer it (lib/telegram-store.ts, lib/telegram-ring.ts); and a chat of the
// space's Telegram kept in hidden chats only with what was chosen there, after the warning.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { callTone } from '../lib/call-tone';
import { randomBytes } from '../lib/crypto';
import { setOpenHiddenPlace, type OpenHiddenPlace } from '../lib/hidden-contacts';
import { answerHiddenCall, hiddenAnswerAt, hiddenRingHoldsLock, hiddenRinging, setHiddenRinging, takeHiddenAnswer } from '../lib/hidden-ring';
import { msgSetNotify, setMessengerNative, startMessenger, stopMessenger } from '../lib/messenger-store';
import { networkCallOn, onNetworkCall } from '../lib/network-call-on';
import { networkRinger } from '../lib/network-ring';
import { onPlaceNetworkRing } from '../lib/network-notices';
import { watchSignalRing } from '../lib/signal-ring';
import { newKey, type StoreKey } from '../lib/store-key';
import { shownTelegramCall, takeTelegramAnswer, telegramCallNameless, telegramCallOn, watchTelegramRing } from '../lib/telegram-ring';
import { closeTelegramPlaces, followTelegramPlaces, runTelegram, setTelegramNative, stopTelegram, telegramChatNotify, telegramNow, telegramSetChatNotify, telegramUnhideChat, type TelegramNativeLike } from '../lib/telegram-store';
import { setCurrentSpace } from '../lock/keys';
import { hiddenHolder } from '../lock/sealed-file';
import { saveTelegram, type TelegramData } from '../lock/telegram-data';
import { files } from './files-memory';

const A = 'content://media/external/audio/media/1';
const B = 'content://media/external/audio/media/2';
const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

/** A phone that writes down what it is asked to play. */
function phone(tone: (video: boolean, chat: string, pocket?: number) => string | undefined = callTone) {
  const played: string[] = [];
  let inCall = false;
  const ringer = networkRinger(
    {
      ring: (video, chat, pocket) => void played.push(`ring ${video ? 'video' : 'voice'} ${tone(video, chat, pocket) ?? 'phone'}`),
      stopRinging: () => void played.push('stop'),
      showOverLock: (on) => void played.push(`lock ${on ? 'over' : 'left'}`),
    },
    {
      ringing: () => !!hiddenRinging(),
      end: () => {
        played.push('hidden ended');
        setHiddenRinging(null);
      },
    },
    () => inCall || hiddenRingHoldsLock(),
  );
  return { ringer, played, take: () => played.splice(0), inCall: (on: boolean) => void (inCall = on) };
}

const settle = (ms = 40) => new Promise((resolve) => setTimeout(resolve, ms));

test('a call rings once however often it is told of, and leaves the lock screen also when no one answered', () => {
  const p = phone((video, chat, pocket) => `${chat}${pocket ?? ''}`);
  p.ringer.follow({ id: '7', video: true, stage: 'ringing' }, { chat: 'signal:5' });
  // Told again, in another object.
  p.ringer.follow({ id: '7', video: true, stage: 'ringing' }, { chat: 'signal:5' });
  assert.deepEqual(p.take(), ['ring video signal:5', 'lock over']);
  // Missed.
  p.ringer.follow({ id: '7', video: true, stage: 'ended' }, { chat: 'signal:5' });
  p.ringer.follow(null, { chat: '' });
  assert.deepEqual(p.take(), ['stop', 'lock left']);
  // Answered: the ring stops at once, the lock screen stays under it until the end.
  p.ringer.follow({ id: '8', video: false, stage: 'ringing' }, { chat: 'telegram:5', pocket: 2 });
  p.ringer.follow({ id: '8', video: false, stage: 'talking' }, { chat: 'telegram:5', pocket: 2 });
  assert.deepEqual(p.take(), ['ring voice telegram:52', 'lock over', 'stop']);
  p.ringer.follow(null, { chat: '' });
  assert.deepEqual(p.take(), ['lock left']);
  // Ours never rings here.
  p.ringer.follow({ id: '9', video: false, stage: 'calling' }, { chat: 'telegram:5' });
  assert.deepEqual(p.take(), []);
  p.ringer.follow({ id: '9', video: false, stage: 'ended' }, { chat: 'telegram:5' });
  assert.deepEqual(p.take(), ['lock left']);
});

test('a Signal call missed while a Telegram call goes on leaves the lock screen to it, and that one leaves it as it ends; the other way too', () => {
  const played: string[] = [];
  const on = { telegram: false, signal: false };
  const audio = { ring: () => void played.push('ring'), stopRinging: () => void played.push('stop'), showOverLock: (over: boolean) => void played.push(`lock ${over ? 'over' : 'left'}`) };
  const none = { ringing: () => false, end: () => undefined };
  const ringers = { telegram: networkRinger(audio, none, () => on.signal), signal: networkRinger(audio, none, () => on.telegram) };
  const say = (network: 'telegram' | 'signal', stage: string) => {
    on[network] = stage !== 'ended';
    ringers[network].follow({ id: '1', video: false, stage }, { chat: network });
    return played.splice(0);
  };
  for (const [first, second] of [['telegram', 'signal'], ['signal', 'telegram']] as const) {
    for (const start of ['ringing', 'calling']) {
      say(first, start);
      say(first, 'talking');
      assert.deepEqual(say(second, 'ringing'), ['ring', 'lock over']);
      assert.deepEqual(say(second, 'ended'), ['stop'], `${first} ${start}`);
      assert.deepEqual(say(first, 'ended'), ['lock left'], `${first} ${start}`);
    }
  }
});

test('two calls one after the other, a hidden ring, and a call of Erevos\'s own that goes on', () => {
  const p = phone((_video, chat) => chat);
  p.ringer.follow({ id: '1', video: false, stage: 'ringing' }, { chat: 'a' });
  // The first is gone without a word of its end, and another rings.
  p.ringer.follow({ id: '2', video: false, stage: 'ringing' }, { chat: 'b' });
  assert.deepEqual(p.take(), ['ring voice a', 'lock over', 'stop', 'lock left', 'ring voice b', 'lock over']);
  // An Erevos call goes on as it ends: the lock screen is that call's.
  p.inCall(true);
  p.ringer.follow(null, { chat: '' });
  assert.deepEqual(p.take(), ['stop']);
  p.inCall(false);
  // One hidden call rings at a time.
  setHiddenRinging({ space: 0, pocket: 1, at: 1 });
  p.ringer.follow({ id: '3', video: false, stage: 'ringing' }, { chat: 'c' });
  assert.deepEqual(p.take(), ['hidden ended', 'ring voice c', 'lock over']);
  assert.equal(hiddenRinging(), null);
  p.ringer.follow(null, { chat: '' });
  p.take();
  // A hidden call rings, or was answered and has not come yet, as this one ends: the lock screen is that one's.
  p.ringer.follow({ id: '5', video: false, stage: 'calling' }, { chat: 'c' });
  setHiddenRinging({ space: 0, pocket: 1, at: 2 });
  p.ringer.follow({ id: '5', video: false, stage: 'ended' }, { chat: 'c' });
  assert.deepEqual(p.take(), []);
  p.ringer.follow({ id: '6', video: false, stage: 'calling' }, { chat: 'c' });
  answerHiddenCall(0, 1);
  setHiddenRinging(null);
  p.ringer.follow({ id: '6', video: false, stage: 'ended' }, { chat: 'c' });
  assert.deepEqual(p.take(), []);
  takeHiddenAnswer();
  assert.ok(read('lib/network-ring-phone.ts').includes('inMatrixCall() || another() || hiddenRingHoldsLock()'));
  // One that rang as a hidden call and is being answered makes no ring, and leaves the lock screen as it ends.
  p.ringer.follow({ id: '4', video: false, stage: 'answering' }, { chat: 'd' });
  p.ringer.follow({ id: '4', video: false, stage: 'talking' }, { chat: 'd' });
  assert.deepEqual(p.take(), []);
  p.ringer.follow({ id: '4', video: false, stage: 'ended' }, { chat: 'd' });
  assert.deepEqual(p.take(), ['lock left']);
});

/** A TDLib signed in everywhere, that only says what the check has it say. */
function quietTdlib() {
  let listener: ((e: { slot: string; updates: string[] }) => void) | null = null;
  const slots: string[] = [];
  // The calls it was told to end.
  const discarded: number[] = [];
  const native = {
    open: async (slot: string) => void slots.push(slot),
    send: async (_slot: string, text: string) => {
      const body = JSON.parse(text) as { '@type': string; call_id?: number };
      if (body['@type'] === 'discardCall') discarded.push(Number(body.call_id));
      return '{"@type":"ok"}';
    },
    close: async () => undefined,
    wipe: async () => undefined,
    addListener: (_event: string, l: typeof listener) => {
      listener = l;
      return { remove: () => void (listener = null) };
    },
  } as unknown as TelegramNativeLike;
  const call = (slot: string, id: number, user: number, state: string, video = false) =>
    listener?.({ slot, updates: [JSON.stringify({ '@type': 'updateCall', call: { id, user_id: user, is_outgoing: false, is_video: video, state: { '@type': state } } })] });
  return { native, slots, discarded, call };
}

const seal = { seen: [], chats: {} };
const place = (space: number, pocket: number, key: StoreKey, nameless = false): OpenHiddenPlace => ({ space, pocket, key, erevos: () => [], messages: () => [], open: () => undefined, takeName: async () => '', nameless });

/** The space's Telegram and a hidden place's, running, with what each keeps; `show` opens or closes the hidden chats. */
async function twoAccounts(data: Partial<TelegramData>, inPlace: Partial<TelegramData>, check: (at: { tdlib: ReturnType<typeof quietTdlib>; space: string; hidden: string; show: (open: boolean, nameless?: boolean) => void; rang: string[] }) => Promise<void>) {
  files.clear();
  const tdlib = quietTdlib();
  const key = newKey(randomBytes);
  const placeKey = newKey(randomBytes);
  await saveTelegram(3, key, { account: true, seal, ...data });
  await saveTelegram(3, placeKey, { account: true, seal, ...inPlace }, hiddenHolder(1));
  setTelegramNative(tdlib.native);
  setCurrentSpace(3, key);
  const rang: string[] = [];
  // As lib/background.ts rings it: one hidden call at a time.
  const stopRing = onPlaceNetworkRing((space, pocket, where, video) => {
    if (hiddenRinging()) return;
    setHiddenRinging({ space, pocket, at: Date.now() });
    rang.push(`${space} ${pocket} ${where} ${video ? 'video' : 'voice'} ${callTone(video, where, pocket) ?? 'phone'}`);
  });
  const show = (open: boolean, nameless = false) => {
    setOpenHiddenPlace(open ? place(3, 1, placeKey, nameless) : null);
    followTelegramPlaces(3, [{ pocket: 1, key: placeKey }], open ? 1 : null);
  };
  try {
    runTelegram();
    await settle();
    const space = tdlib.slots[0];
    show(false);
    await settle();
    const hidden = tdlib.slots[1];
    assert.ok(space && hidden && space !== hidden);
    await check({ tdlib, space, hidden, show, rang });
  } finally {
    stopRing();
    setOpenHiddenPlace(null);
    setHiddenRinging(null);
    takeHiddenAnswer();
    closeTelegramPlaces();
    stopTelegram();
    setCurrentSpace(null);
    setTelegramNative(null);
  }
}

test('a Telegram call to the space rings with its chat\'s own ringtone, for voice and for video, until it is answered or gone', async () => {
  await twoAccounts({ notify: { '5': { ring: A, video: B }, '6': { ring: '' } } }, {}, async ({ tdlib, space, rang }) => {
    const p = phone();
    const stop = watchTelegramRing(p.ringer);
    try {
      tdlib.call(space, 1, 5, 'callStatePending');
      tdlib.call(space, 1, 5, 'callStatePending');
      await settle();
      assert.deepEqual(p.take(), [`ring voice ${A}`, 'lock over']);
      tdlib.call(space, 1, 5, 'callStateExchangingKeys');
      await settle();
      assert.deepEqual(p.take(), ['stop']);
      tdlib.call(space, 1, 5, 'callStateDiscarded');
      await settle();
      assert.deepEqual(p.take(), ['lock left']);
      tdlib.call(space, 2, 5, 'callStatePending', true);
      await settle();
      assert.deepEqual(p.take(), [`ring video ${B}`, 'lock over']);
      // The caller gave up.
      tdlib.call(space, 2, 5, 'callStateDiscarded', true);
      await settle();
      assert.deepEqual(p.take(), ['stop', 'lock left']);
      // A chosen silence, and none of its own.
      tdlib.call(space, 3, 6, 'callStatePending', true);
      await settle();
      assert.deepEqual(p.take(), ['ring video ', 'lock over']);
      tdlib.call(space, 3, 6, 'callStateDiscarded');
      tdlib.call(space, 4, 7, 'callStatePending');
      await settle();
      assert.deepEqual(p.take(), ['stop', 'lock left', 'ring voice phone', 'lock over']);
      // The space closes as it rings.
      stopTelegram();
      await settle();
      assert.deepEqual(p.take(), ['stop', 'lock left']);
      assert.deepEqual(rang, []);
    } finally {
      stop();
    }
  });
});

test('a Telegram call stops what plays or is read aloud as it begins, once, and leaves what started later alone', async () => {
  await twoAccounts({}, {}, async ({ tdlib, space, hidden, show }) => {
    let stopped = 0;
    const off = onNetworkCall(() => void stopped++);
    try {
      // One of the open hidden chats, then one of the space.
      show(true);
      tdlib.call(hidden, 1, 5, 'callStatePending');
      await settle();
      assert.deepEqual([networkCallOn(), stopped], [true, 1]);
      tdlib.call(hidden, 1, 5, 'callStateDiscarded');
      await settle();
      show(false);
      tdlib.call(space, 2, 5, 'callStatePending');
      tdlib.call(space, 2, 5, 'callStatePending');
      await settle();
      assert.deepEqual([networkCallOn(), stopped], [true, 2]);
      // Answered, and all that Telegram tells while it goes on.
      tdlib.call(space, 2, 5, 'callStateExchangingKeys');
      tdlib.call(space, 2, 5, 'callStateReady');
      await settle();
      assert.deepEqual([networkCallOn(), stopped], [true, 2]);
      tdlib.call(space, 2, 5, 'callStateDiscarded');
      await settle();
      assert.deepEqual([networkCallOn(), stopped], [false, 2]);
      // The next one again.
      tdlib.call(space, 3, 5, 'callStatePending', true);
      await settle();
      assert.deepEqual([networkCallOn(), stopped], [true, 3]);
      tdlib.call(space, 3, 5, 'callStateDiscarded', true);
      await settle();
    } finally {
      off();
    }
    const after = stopped;
    tdlib.call(space, 4, 5, 'callStatePending');
    await settle();
    assert.equal(stopped, after);
  });
  // Where what plays or is read aloud in the whole app is stopped (checks/read-aloud.check.ts has Matrix's calls).
  assert.match(read('components/voice-bar.tsx'), /onNetworkCall\(\(\) => \{\s*stopVoice\(\);\s*stopReading\(\);\s*\}\)/);
  assert.ok(read('lib/network-call-on.ts').includes('telegramCallOn() || signalCallOn()'));
});

test('a Telegram call to a closed hidden place rings with no name, once, with its own ringtone only if chosen there, and stops as it is gone', async () => {
  await twoAccounts({ notify: { '5': { ring: A } } }, { notify: { '5': { ring: B, hidden: true }, '6': { ring: B } } }, async ({ tdlib, hidden, rang }) => {
    const p = phone();
    const stop = watchTelegramRing(p.ringer);
    try {
      tdlib.call(hidden, 1, 5, 'callStatePending', true);
      tdlib.call(hidden, 1, 5, 'callStatePending', true);
      assert.deepEqual(rang.splice(0), [`3 1 telegram:5 video ${B}`]);
      await settle();
      // It shows nowhere, and nothing rings with a name.
      assert.equal(shownTelegramCall(), null);
      assert.deepEqual(p.take(), []);
      tdlib.call(hidden, 1, 5, 'callStateDiscarded', true);
      assert.equal(hiddenRinging(), null);
      // Brought with the chat, never chosen there: as the phone rings.
      tdlib.call(hidden, 2, 6, 'callStatePending');
      assert.deepEqual(rang.splice(0), ['3 1 telegram:6 voice phone']);
      // Turned down on the ring screen, then another hidden call rings: this one's end leaves that alone.
      const other = { space: 3, pocket: 1, at: 5 };
      setHiddenRinging(null);
      setHiddenRinging(other);
      tdlib.call(hidden, 2, 6, 'callStateDiscarded');
      assert.equal(hiddenRinging(), other);
      // While that rings, one that comes makes no ring, and its end stops none.
      tdlib.call(hidden, 3, 5, 'callStatePending');
      tdlib.call(hidden, 3, 5, 'callStateDiscarded');
      assert.deepEqual(rang, []);
      assert.equal(hiddenRinging(), other);
      setHiddenRinging(null);
      // The place's account stops as the call rings.
      tdlib.call(hidden, 4, 5, 'callStatePending');
      assert.ok(hiddenRinging());
      closeTelegramPlaces();
      assert.equal(hiddenRinging(), null);
      assert.equal(callTone(false, 'telegram:5', 1), undefined);
      assert.equal(callTone(false, 'telegram:5'), A);
    } finally {
      stop();
    }
  });
});

test('its hidden chats opened to answer it, the call is answered without ringing again; opened for another reason, it rings in them', async () => {
  await twoAccounts({}, { notify: { '5': { ring: B, hidden: true } } }, async ({ tdlib, hidden, show, rang }) => {
    const p = phone();
    const stop = watchTelegramRing(p.ringer);
    try {
      tdlib.call(hidden, 1, 5, 'callStatePending');
      assert.equal(rang.splice(0).length, 1);
      // As components/hidden-ring-screen.tsx answers it.
      answerHiddenCall(3, 1);
      setHiddenRinging(null);
      show(true, true);
      await settle();
      const shown = shownTelegramCall();
      assert.equal(shown?.where, 'place');
      assert.equal(telegramCallNameless(shown!), true);
      // As they close, a moment before its account does, it is gone from the screen: no name comes on it.
      setOpenHiddenPlace(null);
      assert.ok(telegramCallOn('place'));
      assert.equal(shownTelegramCall(), null);
      show(true, true);
      assert.equal(takeTelegramAnswer(shown!), true);
      // It keeps the hidden chats that were opened for it alone open (lib/hidden-answered.ts), until it ends.
      assert.deepEqual([telegramCallOn('place'), telegramCallOn('space'), telegramCallOn()], [true, false, true]);
      // Taken once, and no ring for nothing is counted (lib/moves.ts).
      assert.equal(takeTelegramAnswer(shown!), false);
      assert.equal(hiddenAnswerAt(3, 1), null);
      tdlib.call(hidden, 1, 5, 'callStatePending');
      await settle();
      assert.deepEqual(p.take(), []);
      tdlib.call(hidden, 1, 5, 'callStateExchangingKeys');
      assert.equal(telegramCallOn('place'), true);
      tdlib.call(hidden, 1, 5, 'callStateDiscarded');
      assert.equal(telegramCallOn('place'), false);
      await settle();
      assert.deepEqual(p.take(), ['lock left']);

      // One that comes with them open rings there, with its name, and never as a closed place's.
      show(true);
      tdlib.call(hidden, 2, 5, 'callStatePending');
      await settle();
      assert.deepEqual(p.take(), [`ring voice ${B}`, 'lock over']);
      assert.deepEqual(rang, []);
      assert.equal(telegramCallNameless(shownTelegramCall()!), false);
      // An answer meant for another call of the place is not taken by it.
      answerHiddenCall(3, 1);
      assert.equal(takeTelegramAnswer(shownTelegramCall()!), false);
      assert.ok(hiddenAnswerAt(3, 1));
      takeHiddenAnswer();
      tdlib.call(hidden, 2, 5, 'callStateDiscarded');
      await settle();
      p.take();

      // Rang closed, turned down, and the hidden chats opened later by hand: it rings in them.
      show(false);
      tdlib.call(hidden, 3, 5, 'callStatePending', true);
      setHiddenRinging(null);
      show(true);
      await settle();
      assert.deepEqual(p.take(), [`ring video ${B}`, 'lock over']);
      // The answer came too late: gone before the hidden chats opened, nothing is answered.
      tdlib.call(hidden, 3, 5, 'callStateDiscarded', true);
      show(false);
      tdlib.call(hidden, 4, 5, 'callStatePending');
      answerHiddenCall(3, 1);
      tdlib.call(hidden, 4, 5, 'callStateDiscarded');
      show(true);
      const gone = shownTelegramCall();
      assert.ok(!gone || (gone.call.stage === 'ended' && !takeTelegramAnswer(gone)));
      assert.ok(hiddenAnswerAt(3, 1));
    } finally {
      stop();
    }
  });
});

test('a hidden place\'s Telegram call ends as its hidden chats close, though the place receives on, and shows nothing later', async () => {
  await twoAccounts({}, {}, async ({ tdlib, hidden, space, show }) => {
    show(true);
    for (const [id, state] of [[1, 'callStatePending'], [2, 'callStateExchangingKeys']] as const) {
      tdlib.call(hidden, id, 5, state);
      // Let go of and open again at once, as the chat screen may: the call goes on.
      show(false);
      show(true);
      await settle();
      assert.deepEqual(tdlib.discarded, []);
      show(false);
      // Closed again before the first close was looked at: ended all the same.
      show(true);
      show(false);
      await settle();
      assert.ok(tdlib.discarded.length > 0 && tdlib.discarded.every((one) => one === id), `${tdlib.discarded}`);
      tdlib.discarded.length = 0;
      tdlib.call(hidden, id, 5, 'callStateDiscarded');
      show(true);
      assert.equal(shownTelegramCall(), null);
    }
    // One that had ended, its screen still there as they closed.
    tdlib.call(hidden, 3, 5, 'callStatePending');
    tdlib.call(hidden, 3, 5, 'callStateDiscarded');
    assert.equal(shownTelegramCall()?.call.stage, 'ended');
    show(false);
    await settle();
    show(true);
    assert.equal(shownTelegramCall(), null);
    // The space's own call is none of theirs.
    tdlib.call(space, 4, 5, 'callStateExchangingKeys');
    show(false);
    await settle();
    assert.deepEqual(tdlib.discarded, []);
    assert.equal(shownTelegramCall()?.where, 'space');
  });
});

test('a chat of the space\'s Telegram kept in hidden chats: only what was chosen there counts, it shows no name while they are closed, and back in the space it waits for the warning again', async () => {
  await twoAccounts({ away: [5, 6], notify: { '5': { ring: A }, '6': { ring: A, video: B, hidden: true } } }, { fromSpace: [5, 6] }, async ({ tdlib, space, show, rang }) => {
    assert.equal(callTone(false, 'telegram:5'), undefined);
    assert.equal(callTone(false, 'telegram:6'), A);
    assert.equal(callTone(true, 'telegram:6'), B);
    // What the sheet shows is whole, and says itself what counts.
    assert.deepEqual(telegramChatNotify(5), { ring: A });
    tdlib.call(space, 1, 6, 'callStatePending');
    await settle();
    assert.equal(telegramCallNameless(shownTelegramCall()!), true);
    show(true);
    assert.equal(telegramCallNameless(shownTelegramCall()!), false);
    // Open only for a call answered with no PIN: still no name.
    show(true, true);
    assert.equal(telegramCallNameless(shownTelegramCall()!), true);
    show(true);
    await telegramUnhideChat(6);
    assert.deepEqual(telegramChatNotify(6), { ring: A, video: B });
    assert.equal(callTone(true, 'telegram:6'), B);
    assert.equal(telegramCallNameless(shownTelegramCall()!), false);
    // One with nothing of its own comes back with nothing.
    await telegramSetChatNotify(5, null);
    await telegramUnhideChat(5);
    assert.equal(telegramChatNotify(5), null);
    assert.equal(telegramNow().problem, '');
    assert.deepEqual(rang, []);
  });
});

test('a Signal call rings with its chat\'s own ringtone, once, and leaves the lock screen as it ends', async () => {
  files.clear();
  let listener: ((e: { service: string; json: string }) => void) | null = null;
  setMessengerNative({
    available: () => true,
    setInFront: () => undefined,
    open: async () => null,
    close: async () => undefined,
    setCallTexts: () => undefined,
    call: async (_service: string, op: string) => JSON.stringify({ ok: op === 'loggedIn' ? true : null }),
    addListener: (_event: string, l: typeof listener) => {
      listener = l;
      return { remove: () => void (listener = null) };
    },
  } as never);
  setCurrentSpace(0, newKey(randomBytes));
  const p = phone();
  let began = 0;
  const off = onNetworkCall(() => void began++);
  const say = (callId: string, person: string, stage: string, video = false) => listener?.({ service: 'signal', json: JSON.stringify({ type: 'signalCallState', callId, uuid: `u${person}`, person, name: 'Ann', stage, video, outgoing: false }) });
  let stop = () => undefined as void;
  try {
    await startMessenger(['signal']);
    await settle();
    await msgSetNotify('signal', '9', { ring: A, video: B });
    stop = watchSignalRing(p.ringer);
    say('101', '9', 'ringing', true);
    say('101', '9', 'ringing', true);
    await settle();
    assert.deepEqual(p.take(), [`ring video ${B}`, 'lock over']);
    // Turned down on another phone of theirs, or missed: Erevos leaves the lock screen.
    say('101', '9', 'ended', true);
    await settle();
    assert.deepEqual(p.take(), ['stop', 'lock left']);
    say('102', '9', 'ringing');
    await settle();
    say('102', '9', 'talking');
    await settle();
    assert.deepEqual(p.take(), [`ring voice ${A}`, 'lock over', 'stop']);
    say('102', '9', 'ended');
    say('103', '8', 'ringing');
    await settle();
    assert.deepEqual(p.take(), ['lock left', 'ring voice phone', 'lock over']);
    // Each of the three told once, to what a call stops (components/voice-bar.tsx).
    assert.deepEqual([networkCallOn(), began], [true, 3]);
    // Its engine stops as it rings.
    stop();
    assert.deepEqual(p.take(), ['stop', 'lock left']);
  } finally {
    stop();
    off();
    await stopMessenger();
    setCurrentSpace(null);
    setMessengerNative(null);
  }
});

test('one place rings for each network, Session has one ringtone for all its calls, Messenger none', () => {
  // The call screens ring no more themselves: two rings would stop each other.
  for (const file of ['components/signal-call.tsx', 'components/telegram-call.tsx']) assert.ok(!/\.ring\?\.\(|stopRinging|showOverLock/.test(read(file)), file);
  const layout = read('app/_layout.tsx');
  assert.ok(layout.includes("on.includes('signal') ? watchSignalRing(phoneRinger(telegramCallOn))"));
  assert.ok(layout.includes('telegramHere() ? [watchTelegramRing(phoneRinger(signalCallOn))]'));
  const chat = read('components/msg-chat.tsx');
  assert.ok(chat.includes("calls={service !== 'messenger' && !chat?.group} oneRing={service === 'session'}"));
  // Session never learns before the answer that a call is with video, so nothing of a video ringtone goes to it.
  assert.ok(!read('lib/messenger-store.ts').includes('notify.video'));
});
