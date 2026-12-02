// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+: Export chat for a chat on Telegram, Signal, Session or Messenger (lib/network-export.ts,
// lib/chat-history-plus.ts): what is written out, what is left out, and what is asked first.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { chatText } from '../lib/chat-export';
import { historyWritten } from '../lib/chat-history';
import { msgHistory, networkAsked, telegramHistory, TELEGRAM_MOST } from '../lib/chat-history-plus';
import { setLang } from '../lib/i18n';
import { applyEvent, emptyMsgState, KEEP_MESSAGES, type MsgMessage } from '../lib/messenger';
import { newTgState, readMessage, type TgMessage } from '../lib/telegram';
import type { Shown } from '../lib/telegram-seal';

const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
const tg = (id: number, more: Partial<TgMessage> = {}): TgMessage => ({ id, chatId: 7, outgoing: false, date: 1_800_000_000 + id * 60, edited: 0, sender: 2, kind: 'text', text: `words ${id}`, ...more });
const names = (sender: number) => (sender === 2 ? 'Ann' : '');

test('Telegram: what disappears, waits, failed or only tells of the chat is left out', async () => {
  await setLang('en');
  const list = [
    tg(1),
    tg(2, { vanishes: true }),
    tg(3, { later: 1_900_000_000 }),
    tg(4, { sending: 'failed', outgoing: true }),
    tg(5, { sending: 'pending', outgoing: true }),
    tg(6, { kind: 'service', text: 'joined' }),
    tg(7, { outgoing: true }),
  ];
  const written = telegramHistory(list, new Map(), names, false);
  assert.deepEqual(written.map((m) => m.id), ['1', '7']);
  assert.equal(written[0].at, list[0].date * 1000);
  assert.equal(written[0].by, undefined);
  assert.equal(telegramHistory(list, new Map(), names, true)[0].by, 'Ann');
});

test('Telegram: a message with ErevosGram encryption is written as it was opened, never as its wire text', async () => {
  await setLang('en');
  const shown = new Map<number, Shown>([
    [1, { kind: 'text', text: 'the secret words' }],
    [2, { kind: 'unreadable' }],
    [3, { kind: 'hello' }],
    [4, { kind: 'invite-in' }],
    [5, { kind: 'invite-out' }],
  ]);
  const list = [1, 2, 3, 4, 5].map((id) => tg(id, { text: `🔒EG1:wire${id}` }));
  const written = telegramHistory(list, shown, names, false);
  assert.deepEqual(written.map((m) => m.id), ['1', '2']);
  assert.equal(written[0].text, 'the secret words');
  assert.equal(written[1].locked, true);
  const text = chatText(historyWritten(written), 'Ann', Date.now());
  assert.match(text, /Ann: the secret words/);
  assert.match(text, /Ann: \[Locked message\]/);
  assert.doesNotMatch(text, /wire/);
});

test('Telegram: files by their names, a sticker, a place, a poll, an answer and reactions', async () => {
  await setLang('en');
  const list = [
    tg(1, { kind: 'photo', text: 'at the sea', file: 9 }),
    tg(2, { kind: 'document', text: '', file: 10, fileName: 'plan.pdf' }),
    tg(3, { kind: 'voice', text: '', file: 11, duration: 5 }),
    tg(4, { kind: 'sticker', text: '😀', file: 12 }),
    tg(5, { kind: 'location', text: '', location: { lat: 38, lon: 23.7 } }),
    tg(6, { kind: 'poll', text: '', poll: { id: '1', question: 'When?', options: [{ text: 'Now', votes: 2, percent: 100, chosen: true }, { text: 'Later', votes: 0, percent: 0, chosen: false }], total: 2, closed: false, anonymous: true, multiple: false, revote: false } }),
    tg(7, { replyTo: 1, edited: 5, forward: { name: 'x' }, reactions: [{ emoji: '👍', count: 3, mine: true }, { emoji: '❤', count: 1, mine: false }, { emoji: '', count: 1, mine: false, custom: '55' }] }),
    tg(8, { kind: 'contact', text: '', contact: { name: 'Bo', phone: '+30' } }),
    tg(9, { kind: 'call', text: '' }),
  ];
  const written = telegramHistory(list, new Map(), names, false);
  assert.deepEqual(written[0].files, [{ kind: 'photo', name: '' }]);
  assert.equal(written[0].text, 'at the sea');
  assert.deepEqual(written[1].files, [{ kind: 'file', name: 'plan.pdf' }]);
  assert.deepEqual(written[2].files, [{ kind: 'sound', name: '', voice: true, ms: 5000 }]);
  assert.equal(written[3].sticker, true);
  assert.deepEqual(written[4].place, { lat: 38, lon: 23.7 });
  assert.deepEqual(written[5].poll, { q: 'When?', o: ['Now', 'Later'], voted: [{ chose: [0], name: 'You' }] });
  assert.equal(written[6].replyTo, '1');
  assert.equal(written[6].edited, true);
  assert.equal(written[6].forwarded, true);
  assert.deepEqual(written[6].reactions, [{ emoji: '👍', name: 'You +2' }, { emoji: '❤', name: '1' }]);
  assert.equal(written[7].text, '[Contact card: Bo, +30]');
  assert.equal(written[8].text, '[Call]');
  const text = chatText(historyWritten(written), 'Ann', Date.now());
  assert.match(text, /\[File: plan\.pdf\]/);
  assert.match(text, /Sticker: 😀/);
  assert.match(text, /answering “/);
});

test('Telegram: a message that deletes itself is marked as it is read', () => {
  const s = newTgState();
  const raw = (more: Record<string, unknown>) => ({ id: 1, chat_id: 7, date: 5, content: { '@type': 'messageText', text: { text: 'x' } }, sender_id: { '@type': 'messageSenderUser', user_id: 2 }, ...more });
  assert.equal(readMessage(s, raw({}))?.vanishes, undefined);
  assert.equal(readMessage(s, raw({ auto_delete_in: 0 }))?.vanishes, undefined);
  assert.equal(readMessage(s, raw({ auto_delete_in: 86400 }))?.vanishes, true);
  assert.equal(readMessage(s, raw({ self_destruct_type: { '@type': 'messageSelfDestructTypeTimer', self_destruct_time: 10 } }))?.vanishes, true);
});

const msg = (id: string, more: Partial<MsgMessage> = {}): MsgMessage => ({ id, thread: '5', sender: 'p1', name: 'Ann', text: `words ${id}`, ms: 1_800_000_000_000 + Number(id) * 60_000, mine: false, encrypted: true, forwarded: false, edited: false, attachments: [], replyTo: null, reactions: {}, ...more });
const file = (kind: string, more: Record<string, unknown> = {}) => ({ kind, url: '', playUrl: '', mime: '', w: 0, h: 0, name: '', title: '', link: '', ...more });

test('Signal, Session, Messenger: a message that disappears is left out, files are only named', async () => {
  await setLang('en');
  const list = [
    msg('1'),
    msg('2', { expiresIn: 30 }),
    msg('3', { mine: true, sender: 'me', name: '', attachments: [file('image', { name: 'sea.jpg' }), file('audio', { title: 'voice' })], text: '' }),
    msg('4', { attachments: [file('sticker')], text: '' }),
    msg('5', { attachments: [file('link', { title: 'A page', link: 'https://example.org/a' })], text: 'look' }),
    msg('6', { attachments: [file('location', { link: 'geo:1,2' }), file('contact', { name: 'Bo' })], text: '' }),
    msg('7', { replyTo: { id: '1', text: 'words 1', sender: 'p1', name: 'Ann' }, edited: true, forwarded: true, reactions: { me: '👍', p1: '❤', p9: '🎉' } }),
  ];
  const written = msgHistory(list, 'Ann', false);
  assert.deepEqual(written.map((m) => m.id), ['1', '3', '4', '5', '6', '7']);
  assert.deepEqual(written[1].files, [{ kind: 'photo', name: 'sea.jpg' }, { kind: 'sound', name: '', voice: true }]);
  assert.equal(written[2].sticker, true);
  assert.equal(written[3].text, 'look\nA page https://example.org/a');
  assert.equal(written[4].text, '[Location] geo:1,2\n[Contact card: Bo]');
  assert.equal(written[5].replyTo, '1');
  assert.deepEqual(written[5].reactions, [{ emoji: '👍', name: 'You' }, { emoji: '❤', name: 'Ann' }, { emoji: '🎉', name: 'Ann' }]);
  assert.equal(written[0].by, undefined);
  const group = msgHistory(list, 'Friends', true);
  assert.equal(group[0].by, 'Ann');
  assert.equal(group[5].reactions?.[2].name, '…');
  const text = chatText(historyWritten(written), 'Ann', Date.now());
  assert.match(text, /You: \[Photo: sea\.jpg\]/);
  assert.match(text, /Ann \(forwarded, edited, answering “words 1”\): words 7/);
  assert.doesNotMatch(text, /words 2/);
});

test('Signal, Session: how long a message lasts is read from the engine, and kept when it comes again', () => {
  let s = emptyMsgState();
  const event = (more: Record<string, unknown>) => ({ type: 'message', message: { thread: '5', id: 'a', sender: 'p1', name: 'Ann', text: 'x', ms: Date.now(), mine: false, encrypted: true, ...more } });
  s = applyEvent(s, event({ expiresIn: 30, expireFrom: 'read' }));
  assert.equal(s.messages['5'][0].expiresIn, 30);
  s = applyEvent(s, event({ expiresIn: 30, expireFrom: 'read', attachments: [] }));
  assert.equal(s.messages['5'][0].expiresIn, 30);
  s = applyEvent(emptyMsgState(), event({}));
  assert.equal(s.messages['5'][0].expiresIn, undefined);
});

test('the question: the same as every export, a hidden chat’s warning first, then how far back the file goes', async () => {
  await setLang('en');
  const telegram = networkAsked('Telegram', false);
  assert.match(telegram, /^Its messages are written to a text file[\s\S]*not encrypted[\s\S]*\n\nOlder messages are fetched from Telegram first, the latest 5000 at most\.$/);
  assert.equal(TELEGRAM_MOST, 5000);
  const hidden = networkAsked('Telegram', true);
  assert.match(hidden, /^This chat is among hidden chats: the file, outside Erevos, shows that the chat exists/);
  assert.ok(hidden.endsWith(telegram));
  assert.ok(networkAsked('Signal', false).endsWith(`Of a Signal chat, the messages it shows here are written out: its latest ${KEEP_MESSAGES} at most.`));
});

test('both screens have Export chat, and Telegram’s older messages stay out of the thread', () => {
  const telegram = read('../app/telegram-chat.tsx');
  assert.match(telegram, /title=\{t\('Export chat'\)\}[\s\S]{0,400}?exportNetworkChat\(\{\s*network: 'Telegram',\s*name: chat\.title,\s*hidden: where !== 'space' \|\| keptHere,/);
  assert.match(telegram, /await telegramWritten\(chatId, TELEGRAM_MOST\)/);
  const others = read('../components/msg-chat.tsx');
  assert.match(others, /title=\{t\('Export chat'\)\}[\s\S]{0,400}?exportNetworkChat\(\{\s*network: SERVICE_NAMES\[service\],/);
  assert.match(others, /msgHistory\(messengerNow\(service\)\.messages\[key\] \?\? \[\], name, !!chat\?\.group\)/);
  const store = read('../lib/telegram-store.ts');
  const written = store.slice(store.indexOf('export async function telegramWritten('), store.indexOf('/** Marks messages read'));
  assert.ok(written.length > 200);
  // Neither into the chat's own list, nor opened now: only what was opened before.
  assert.doesNotMatch(written, /addHistory|openWire|seal\.shown\(|told\(\)/);
  assert.match(written, /it\.seal\.openedBefore\(chatId, m\.text\)/);
  const helper = read('../lib/network-export.ts');
  assert.match(helper, /if \(!\(await choose\(t\('Export this chat\?'\), networkAsked\(network, hidden\), t\('Cancel'\), t\('Export'\)\)\)\) return;/);
});
