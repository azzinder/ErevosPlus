// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Tracking left out of links (#236, lib/link-clean.ts) in Erevos+'s own networks too: what is typed
// in a Telegram chat or one of its threads (a message, an edit, one for later, a photo's or a file's
// words) and in a Signal, Session or Messenger chat goes through wordsToSend, as in every chat.
// Opening a link there already goes through openLink (components/telegram-link-open.ts).
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

// Every place a file takes typed words from its draft to send them.
const typed = (source: string) => [...source.matchAll(/const (\w+) = (.*draft\.trim\(\).*);/g)].map((m) => ({ name: m[1], value: m[2] }));

test('a Telegram chat sends, edits, sends for later and captions without the tracking', () => {
  const source = read('app/telegram-chat.tsx');
  assert.match(source, /import \{ wordsToSend \} from '\.\.\/lib\/link-clean';/);
  const taken = typed(source);
  assert.deepEqual(taken.map((x) => x.name).sort(), ['caption', 'text', 'text']);
  for (const x of taken) assert.equal(x.value, 'wordsToSend(draft.trim())', x.name);
  // The edit goes with the same words as a new message.
  assert.match(source, /telegramEdit\(chatId, target, text\)/);
});

test('a Telegram thread sends and captions without the tracking', () => {
  const source = read('app/telegram-thread.tsx');
  assert.match(source, /import \{ wordsToSend \} from '\.\.\/lib\/link-clean';/);
  const taken = typed(source);
  assert.deepEqual(taken.map((x) => x.name).sort(), ['caption', 'text']);
  for (const x of taken) assert.equal(x.value, 'wordsToSend(draft.trim())', x.name);
});

test('a Signal, Session or Messenger chat sends without the tracking', () => {
  const source = read('components/msg-chat.tsx');
  assert.match(source, /import \{ wordsToSend \} from '\.\.\/lib\/link-clean';/);
  const taken = typed(source);
  assert.deepEqual(taken.map((x) => x.name), ['text']);
  assert.equal(taken[0].value, 'wordsToSend(draft.trim())');
  assert.match(source, /msgSend\(service, key, text,/);
});

test('a link tapped in a Telegram chat, not Telegram\'s own, opens through openLink', () => {
  const source = read('components/telegram-link-open.ts');
  assert.equal(source.match(/openLink\(url\)/g)?.length, 2);
});
