// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// The one card for a network's connection problem (components/network-trouble.tsx): its «Try again»
// cuts the wait between tries short (lib/wake-early.ts), and every network of Erevos+ shows it.

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { WakeEarly } from '../lib/wake-early';

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('a pause between tries ends early when woken, and says so; one left alone ends by itself', async () => {
  const tries = new WakeEarly();
  const started = Date.now();
  const long = tries.sleep(60_000);
  assert.equal(tries.waiting, 1);
  tries.wake();
  assert.equal(await long, true);
  assert.ok(Date.now() - started < 1000);
  assert.equal(tries.waiting, 0);
  assert.equal(await tries.sleep(5), false);
  // Woken with no one pausing: nothing waits for the next pause.
  tries.wake();
  assert.equal(await tries.sleep(5), false);
});

test('XMPP and Matrix pause between tries through it, and start the waits over when woken', () => {
  for (const [path, name] of [
    ['lib/xmpp-store.ts', 'xmppTryAgain'],
    ['lib/matrix-store.ts', 'matrixTryAgain'],
  ] as const) {
    const text = source(path);
    assert.match(text, /wait = \(await tries\.sleep\(wait\)\) \? 2000 : Math\.min\(wait \* 2, /, path);
    assert.doesNotMatch(text, /setTimeout\(resolve, wait\)/, path);
    assert.match(text, new RegExp(`export function ${name}\\(\\): void \\{\\n  tries\\.wake\\(\\);`), path);
  }
  assert.match(source('lib/telegram-store.ts'), /export async function telegramTryAgain\(\)/);
  assert.match(source('lib/messenger-store.ts'), /export async function msgTryAgain\(service: MsgService\)/);
});

test('every network screen and chat shows the card, with «Try again» to its own store', () => {
  const shows: [string, RegExp][] = [
    ['app/telegram.tsx', /<NetworkTrouble network="Telegram" problem=\{problem\} tryAgain=\{telegramTryAgain\} \/>/],
    ['app/telegram-chat.tsx', /<NetworkTrouble network="Telegram" problem=\{now\.problem\} tryAgain=\{telegramTryAgain\} settings=/],
    ['app/matrix.tsx', /<NetworkTrouble network="Matrix" problem=\{problem\} tryAgain=\{matrixTryAgain\} \/>/],
    ['app/matrix-chat.tsx', /<NetworkTrouble network="Matrix" problem=\{now\.problem\} tryAgain=\{matrixTryAgain\} settings=/],
    ['app/xmpp.tsx', /<NetworkTrouble network="XMPP" problem=\{problem\} tryAgain=\{xmppTryAgain\} \/>/],
    ['app/xmpp-chat.tsx', /<NetworkTrouble network="XMPP" problem=\{now\.problem\} tryAgain=\{xmppTryAgain\} settings=/],
    ['components/msg-account.tsx', /<NetworkTrouble network=\{name\} problem=\{state\.status\} tryAgain=\{\(\) => msgTryAgain\(service\)\} \/>/],
    ['components/msg-chat.tsx', /<NetworkTrouble network=\{SERVICE_NAMES\[service\]\} problem=\{state\.status\} tryAgain=\{\(\) => msgTryAgain\(service\)\} settings=/],
  ];
  for (const [path, card] of shows) assert.match(source(path), card, path);
  // The problem is no longer only a grey line where the card stands.
  for (const path of ['app/telegram-chat.tsx', 'app/matrix-chat.tsx', 'app/xmpp-chat.tsx']) {
    assert.doesNotMatch(source(path), /\{note \|\| now\.problem \? <Text tone="muted">\{note \|\| now\.problem\}<\/Text> : null\}/, path);
  }
});

test('the card says what happened, that the chats here are safe, and has «Try again»', () => {
  const text = source('components/network-trouble.tsx');
  for (const said of ["t('{network} is not connected', { network })", "t('What happened: {problem}', { problem })", "t('The chats already here stay on this phone, encrypted.", "t('Try again')", "t('Connection settings')"]) {
    assert.ok(text.includes(said), said);
  }
  assert.match(text, /if \(!problem\) return null;/);
});
