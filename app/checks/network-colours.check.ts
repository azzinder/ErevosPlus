// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+: a colour chosen for one person's bubbles in the groups of Telegram, Signal, Session and
// Messenger (#298): kept encrypted with the space and told to no engine, two chosen at once both
// kept, one that could not be written taken back, and drawn as in Erevos's own groups.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { randomBytes } from '../lib/crypto';
import { msgColoursOf, msgNotifyOf, msgSetColour, msgSetNotify, setMessengerNative, startMessenger, stopMessenger } from '../lib/messenger-store';
import { checkedChatColours, colourChanges, MAX_COLOUR_CHATS, withChatColour, type ChatColours } from '../lib/network-colours';
import { closeTelegramPlaces, followTelegramPlaces, runTelegram, setTelegramNative, stopTelegram, telegramColours, telegramLeave, telegramNow, telegramSetColour, telegramSetShots, telegramShots } from '../lib/telegram-store';
import { MAX_PERSON_COLOURS } from '../lib/person-colour';
import { setCurrentSpace } from '../lock/keys';
import { checkedMsgOwnData, loadMsgOwn } from '../lock/msg-own-data';
import { hiddenHolder } from '../lock/sealed-file';
import { checkedTelegram, loadTelegram, saveTelegram } from '../lock/telegram-data';
import { files } from './files-memory';

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const RED = '#E11D48';
const BLUE = '#0EA5E9';
const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));

/** The phone's storage is full for as long as `work` takes. */
async function full(work: () => Promise<void>): Promise<void> {
  files.set = () => {
    throw new Error('no space left');
  };
  try {
    await work();
  } finally {
    delete (files as { set?: unknown }).set;
  }
}

test('the colours of each group are read again whole, and one that is broken loses only itself', () => {
  const kept = { 'signal:-5': { '-77': RED.toLowerCase(), '-78': 'red' }, 'sms:1': { a: RED }, 'session:9': ['x'], 'messenger:3': { '100': BLUE } };
  assert.deepEqual(checkedMsgOwnData({ colours: kept }).colours, { 'signal:-5': { '-77': RED }, 'messenger:3': { '100': BLUE } });
  for (const wrong of [undefined, null, 'x', [], 5]) {
    assert.deepEqual(checkedMsgOwnData({ colours: wrong }).colours, {});
    assert.equal('colours' in checkedTelegram({ account: true, colours: wrong }), false);
  }
  // An Erevos+ before kept none, and the rest is as it was.
  assert.deepEqual(checkedMsgOwnData({ signalTor: 'always' }).colours, {});
  const telegram = checkedTelegram({ account: true, shots: [-7], colours: { '-7': { '42': RED }, x: { '42': RED }, '-8': {} } });
  assert.deepEqual(telegram.colours, { '-7': { '42': RED } });
  assert.deepEqual(telegram.shots, [-7]);
});

test('Automatic leaves nothing behind, and past the most the groups changed longest ago go', () => {
  const one = withChatColour({}, '-7', '42', RED);
  const two = withChatColour(one, '-7', '43', BLUE);
  assert.deepEqual(one, { '-7': { '42': RED } }, 'the one before is not changed');
  assert.deepEqual(withChatColour(two, '-7', '42', ''), { '-7': { '43': BLUE } });
  assert.deepEqual(withChatColour(one, '-7', '42', ''), {});
  assert.deepEqual(withChatColour({}, '-7', '42', 'not a colour'), {});
  let many: ChatColours = {};
  for (let i = 1; i <= MAX_COLOUR_CHATS; i++) many = withChatColour(many, `signal:${i}`, 'a', RED);
  many = withChatColour(many, 'signal:1', 'b', BLUE);
  many = withChatColour(many, 'signal:new', 'a', BLUE);
  assert.equal(Object.keys(many).length, MAX_COLOUR_CHATS);
  assert.deepEqual(many['signal:1'], { a: RED, b: BLUE });
  assert.equal('signal:2' in many, false);
  assert.equal(Object.keys(checkedChatColours(many, /^signal:/)).length, MAX_COLOUR_CHATS);
});

test('in a group with no room left the one just chosen stays, whatever number Telegram gave them', () => {
  let all: ChatColours = {};
  for (let i = 0; i < MAX_PERSON_COLOURS; i++) all = withChatColour(all, '-7', String(1000 + i), RED);
  all = withChatColour(all, '-7', '5', BLUE);
  assert.equal(all['-7']['5'], BLUE);
  assert.equal(Object.keys(all['-7']).length, MAX_PERSON_COLOURS);
  // One who has a colour already takes nobody's place.
  const again = withChatColour(all, '-7', '5', RED);
  assert.deepEqual(Object.keys(again['-7']), Object.keys(all['-7']));
});

test('two chosen at once are both kept, and one that could not be written is taken back alone', async () => {
  const change = colourChanges();
  let all: ChatColours = {};
  let written: ChatColours = {};
  let fails = 0;
  const place = {
    get: () => all,
    set: (now: ChatColours) => void (all = now),
    save: async () => {
      const now = all;
      await settle(1);
      if (fails-- > 0) throw new Error('no space left');
      written = now;
    },
  };
  await Promise.all([change(place, '-7', '42', RED), change(place, '-7', '43', BLUE), change(place, '-8', '42', BLUE)]);
  assert.deepEqual(written, { '-7': { '42': RED, '43': BLUE }, '-8': { '42': BLUE } });
  assert.deepEqual(all, written);
  // Two swatches tapped one after the other on a full phone: back to what is kept, not to the first of them.
  fails = 2;
  const both = await Promise.allSettled([change(place, '-7', '42', BLUE), change(place, '-7', '42', '#16A34A')]);
  assert.deepEqual(both.map((r) => r.status), ['rejected', 'rejected']);
  assert.deepEqual(all, written);
  // And the next one goes as any.
  fails = 0;
  await change(place, '-7', '42', '');
  assert.deepEqual(written, { '-7': { '43': BLUE }, '-8': { '42': BLUE } });
});

test('Signal, Session and Messenger: kept with the space, told to no engine, and not in memory once it closes', async () => {
  files.clear();
  const asked: string[] = [];
  setMessengerNative({
    available: () => true,
    setInFront: () => undefined,
    open: async () => null,
    close: async () => undefined,
    setCallTexts: () => undefined,
    call: async (...args: unknown[]) => {
      asked.push(JSON.stringify(args));
      return JSON.stringify({ ok: null });
    },
    addListener: () => ({ remove: () => undefined }),
  } as never);
  const key = randomBytes(32);
  try {
    setCurrentSpace(0, key);
    // Before the engines were started too, and at once: each reads what is kept first.
    await Promise.all([msgSetColour('signal', '-5', '-77', RED), msgSetColour('signal', '-5', '-78', BLUE), msgSetColour('session', '-9', '-77', BLUE)]);
    await startMessenger([]);
    await msgSetNotify('signal', '-5', { until: 5_000_000_000_000 });
    assert.deepEqual(msgColoursOf('signal', '-5'), { '-77': RED, '-78': BLUE });
    assert.equal(msgColoursOf('messenger', '-5'), undefined, 'not another network\'s chat of the same number');
    await full(() => assert.rejects(msgSetColour('signal', '-5', '-77', BLUE), /no space left/));
    assert.deepEqual(msgColoursOf('signal', '-5'), { '-77': RED, '-78': BLUE });
    assert.doesNotMatch([...files.values()].join(), /E11D48/i, 'never in the clear');
    await stopMessenger();
    assert.equal(msgColoursOf('signal', '-5'), undefined);
    await startMessenger([]);
    assert.deepEqual(msgColoursOf('signal', '-5'), { '-77': RED, '-78': BLUE });
    assert.equal(msgNotifyOf('signal', '-5')?.until, 5_000_000_000_000);
    await msgSetColour('session', '-9', '-77', '');
    assert.deepEqual((await loadMsgOwn(key)).colours, { 'signal:-5': { '-77': RED, '-78': BLUE } });
    assert.doesNotMatch(asked.join(), /colour|E11D48|0EA5E9/i);
  } finally {
    await stopMessenger();
    setCurrentSpace(null);
    setMessengerNative(null as never);
  }
});

test('Telegram: kept with the space, told to nobody, and gone with the account', async () => {
  files.clear();
  const sent: string[] = [];
  setTelegramNative({
    open: async () => undefined,
    send: async (_slot: string, text: string) => void sent.push(text),
    close: async () => undefined,
    wipe: async () => undefined,
    addListener: () => ({ remove: () => undefined }),
  } as never);
  const key = randomBytes(32);
  try {
    await saveTelegram(0, key, checkedTelegram({ account: false }));
    setCurrentSpace(0, key);
    await assert.rejects(telegramSetColour(-7, '42', RED), /Telegram is not running/);
    runTelegram();
    for (let i = 0; i < 100 && !telegramNow().loaded; i++) await settle(5);
    assert.equal(telegramColours(-7), undefined);
    await Promise.all([telegramSetColour(-7, '42', RED), telegramSetColour(-7, '43', BLUE), telegramSetShots(-7, true)]);
    assert.deepEqual(telegramColours(-7), { '42': RED, '43': BLUE });
    await full(() => assert.rejects(telegramSetColour(-7, '42', BLUE), /no space left/));
    assert.deepEqual(telegramColours(-7), { '42': RED, '43': BLUE });
    assert.equal(telegramShots(-7), true);
    await telegramSetColour(-7, '43', '');
    assert.deepEqual((await loadTelegram(0, key)).colours, { '-7': { '42': RED } });
    assert.doesNotMatch(sent.join(), /colour|E11D48|0EA5E9/i);
    await telegramLeave(false);
    assert.equal(telegramColours(-7), undefined);
    assert.equal('colours' in (await loadTelegram(0, key)), false);
  } finally {
    stopTelegram();
    setCurrentSpace(null);
    setTelegramNative(null);
  }
});

test('hidden chats with a Telegram of their own have their own colours, and the space has its own', async () => {
  files.clear();
  setTelegramNative({
    open: async () => undefined,
    send: async () => undefined,
    close: async () => undefined,
    wipe: async () => undefined,
    addListener: () => ({ remove: () => undefined }),
  } as never);
  const key = randomBytes(32);
  const placeKey = randomBytes(32);
  const show = (open: boolean) => followTelegramPlaces(0, [{ pocket: 1, key: placeKey }], open ? 1 : null);
  try {
    // The same group in both: two accounts of one person.
    await saveTelegram(0, key, checkedTelegram({ account: false, colours: { '-7': { '42': RED } } }));
    await saveTelegram(0, placeKey, checkedTelegram({ account: false }), hiddenHolder(1));
    setCurrentSpace(0, key);
    runTelegram();
    show(true);
    for (let i = 0; i < 100 && !(telegramNow().loaded && telegramNow('place').loaded); i++) await settle(5);
    assert.equal(telegramColours(-7, 'place'), undefined, 'not the space\'s');
    await telegramSetColour(-7, '42', BLUE, 'place');
    assert.deepEqual(telegramColours(-7, 'place'), { '42': BLUE });
    assert.deepEqual(telegramColours(-7), { '42': RED }, 'nor the hidden chats\' in the space');
    assert.deepEqual((await loadTelegram(0, placeKey, hiddenHolder(1))).colours, { '-7': { '42': BLUE } });
    assert.deepEqual((await loadTelegram(0, key)).colours, { '-7': { '42': RED } });
    // Closed, they say nothing and take nothing.
    show(false);
    assert.equal(telegramColours(-7, 'place'), undefined);
    await assert.rejects(telegramSetColour(-7, '42', RED, 'place'), /Telegram is not running/);
    assert.deepEqual((await loadTelegram(0, placeKey, hiddenHolder(1))).colours, { '-7': { '42': BLUE } });
  } finally {
    closeTelegramPlaces();
    stopTelegram();
    setCurrentSpace(null);
    setTelegramNative(null);
  }
});

test('a bubble is drawn again as its colour changes, filled with it, and with the edge only where it is not', () => {
  for (const [file, shared] of [
    ['components/telegram-bubble.tsx', /String\(message\.sender\), writer && !mine \? colour : ''\)/],
    ['components/msg-chat.tsx', /message\.sender, group && !mine \? colour : ''\)/],
  ] as const) {
    const code = read(file);
    assert.match(code, shared, file);
    // Kept as drawn while nothing it shows changed (memo): the colour is among what it shows.
    assert.match(code, /a\.colour === b\.colour &&/, file);
    assert.match(code, /softBubble\(look\.bubbles, their\.colors, mine, look\.chatView\)/, file);
    assert.match(code, /<BubbleInks mine=\{mine\} colour=\{their\.filled \? colour : ''\}>/, file);
    assert.match(code, /&& !flat (?:&& !mine )?&& !their\.filled \? \{ borderLeftWidth: PERSON_EDGE, borderLeftColor: their\.ink \} : null/, file);
    assert.doesNotMatch(code, /personInk\(/, `${file}: one ink, the one the bubble was made with`);
  }
});

test('it is offered from a message of someone else in a group, never in a chat of two, a channel or Clear view', () => {
  const chat = read('app/telegram-chat.tsx');
  assert.match(chat, /if \(chat\?\.type === 'group' && !m\.outgoing && m\.sender && !look\.clear\) actions\.push\(\{ title: t\('Colour for \{name\}'/);
  assert.match(chat, /const colours = chat\.type === 'group' \? telegramColours\(chatId, where\) : undefined;/);
  assert.match(chat, /telegramSetColour\(chatId, who, hex, where\)/);
  // The replies to a message live in a group of their own under a channel's post: its colours, not the channel's.
  const thread = read('app/telegram-thread.tsx');
  assert.match(thread, /if \(!m\.outgoing && m\.sender && !look\.clear\) actions\.push\(\{ title: t\('Colour for \{name\}'/);
  assert.match(thread, /const colours = telegramColours\(at, where\);/);
  assert.match(thread, /telegramSetColour\(at, who, hex, where\)/);
  const msg = read('components/msg-chat.tsx');
  assert.match(msg, /\.\.\.\(chat\?\.group && !m\.mine && m\.sender && m\.name && !look\.clear \? \[\{ title: t\('Colour for \{name\}'/);
  assert.match(msg, /const colours = chat\?\.group \? msgColoursOf\(service, key\) : undefined;/);
});
