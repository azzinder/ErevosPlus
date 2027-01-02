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
  // XMPP's accounts each have waits of their own, all woken by it.
  for (const [path, name, naps, wake] of [
    ['lib/xmpp-store.ts', 'xmppTryAgain', 'it\\.naps', 'wakeAll\\(\\)'],
    ['lib/matrix-store.ts', 'matrixTryAgain', 'tries', 'tries\\.wake\\(\\)'],
  ] as const) {
    const text = source(path);
    assert.match(text, new RegExp(`wait = \\(await ${naps}\\.sleep\\(wait\\)\\) \\? 2000 : Math\\.min\\(wait \\* 2, `), path);
    assert.doesNotMatch(text, /setTimeout\(resolve, wait\)/, path);
    assert.match(text, new RegExp(`export function ${name}\\(\\): void \\{\\n  ${wake};`), path);
  }
  assert.match(source('lib/telegram-store.ts'), /export async function telegramTryAgain\(\)/);
  assert.match(source('lib/messenger-store.ts'), /export async function msgTryAgain\(service: MsgService\)/);
});

test('every network screen and chat shows the card, with «Try again» to its own store', () => {
  // The card's own attributes, in any order or lines, up to its end.
  const card = (network: string, retry: string, inChat: boolean) =>
    new RegExp(`<NetworkTrouble\\s+network=${network}\\s+problem=[^>]*?tryAgain=${retry}${inChat ? '[^>]*?settings=' : ''}`);
  const shows: [string, RegExp][] = [
    ['app/telegram.tsx', card('"Telegram"', '\\{telegramTryAgain\\}', false)],
    ['app/telegram-chat.tsx', card('"Telegram"', '\\{telegramTryAgain\\}', true)],
    ['app/matrix.tsx', card('"Matrix"', '\\{matrixTryAgain\\}', false)],
    ['app/matrix-chat.tsx', card('"Matrix"', '\\{matrixTryAgain\\}', true)],
    ['app/xmpp.tsx', card('"XMPP"', '\\{xmppTryAgain\\}', false)],
    ['app/xmpp-chat.tsx', card('"XMPP"', '\\{xmppTryAgain\\}', true)],
    ['components/msg-account.tsx', card('\\{name\\}', '\\{\\(\\) => msgTryAgain\\(service\\)\\}', false)],
    ['components/msg-chat.tsx', card('\\{SERVICE_NAMES\\[service\\]\\}', '\\{\\(\\) => msgTryAgain\\(service\\)\\}', true)],
  ];
  for (const [path, shown] of shows) assert.match(source(path), shown, path);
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

test('a problem only the person can fix says so, with no «Try again», and a tap does not wipe it', () => {
  const card = source('components/network-trouble.tsx');
  const needs = card.slice(card.indexOf('if (needsYou) {'), card.indexOf('  return (\n    <Card style={{ borderColor: colors.danger }}>\n      <Text variant="bodyStrong">{`⚠️ ${t(\'{network} is not connected\''));
  assert.ok(needs.includes("t('{network} needs you', { network })"));
  assert.ok(needs.includes("t('Trying again does not fix this."));
  assert.ok(!needs.includes("t('Try again')"), 'no «Try again» when it needs the person');
  assert.ok(!needs.includes('usually wait'), 'no waiting line when it needs the person');
  // Each store marks those problems, and tells the screens.
  const matrix = source('lib/matrix-store.ts');
  assert.match(matrix, /it\.problem = t\('The Matrix server signed this device out\. Sign in again\.'\);\n\s+it\.needsYou = it\.problem;/);
  assert.match(matrix, /it\.problem = t\('A backup was restored here: sign in to Matrix again[^']*'\);\n\s+it\.needsYou = it\.problem;/);
  const xmpp = source('lib/xmpp-store.ts');
  assert.match(xmpp, /if \(condition === 'not-authorized'\) it\.needsYou = it\.problem;/);
  assert.doesNotMatch(xmpp, /condition === 'conflict'\) it\.needsYou/);
  assert.match(xmpp, /!live\.running && live\.problem !== live\.needsYou\) void loop\(live\);/);
  const telegram = source('lib/telegram-store.ts');
  assert.match(telegram, /it\.problem = t\("Telegram's sign-in from the backup could not go back: \{error\}"[^;]*;\n\s+it\.needsYou = it\.problem;/);
  assert.match(telegram, /if \(it\.problem && it\.problem === it\.needsYou\) return;\n  if \(!it\.running\) \{/);
  // Signed in again by the person: the notice goes, and the backup's sign-in is not put back later.
  assert.match(telegram, /if \(!wasReady && it\.state\.auth\.kind === 'ready'\) \{[\s\S]{0,700}?if \(it\.needsYou && it\.problem === it\.needsYou\) \{\n\s+it\.problem = '';\n\s+it\.needsYou = undefined;[\s\S]{0,120}?void restoreDoneFor\(it\.slot\)/);
  for (const text of [matrix, xmpp, telegram]) assert.match(text, /needsYou: !!it\?\.problem && it\.problem === it\.needsYou/);
  for (const path of ['app/telegram.tsx', 'app/telegram-chat.tsx', 'app/matrix.tsx', 'app/matrix-chat.tsx', 'app/xmpp.tsx', 'app/xmpp-chat.tsx']) {
    assert.match(source(path), /needsYou=\{now\.needsYou\}/, path);
  }
});
