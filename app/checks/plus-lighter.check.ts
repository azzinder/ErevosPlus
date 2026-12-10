// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+'s part of the lighter app and of the log for testing: its networks start by their place
// among those on, its chats draw the latest messages first, and its engines are noted without a
// word of what they hold.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('Telegram, Messenger, Signal and Session start after what is on before them', () => {
  const layout = read('app/_layout.tsx');
  assert.match(layout, /const plusStep = \(erevos \? 4 : 1\) \+ \(\['matrix', 'xmpp', 'nostr'\] as const\)\.filter\(\(m\) => moduleOn\(m\)\)\.length;/);
  assert.match(layout, /startLater\(plusStep, startTelegram\)/);
  assert.match(layout, /startLater\(plusStep \+ \(moduleOn\('telegram'\) \? 1 : 0\), \(\) => startMsgServices\(msg\)\)/);
  assert.doesNotMatch(layout, /Promise\.all\(\[[^\]]*start(Telegram|MsgServices)/);
});

test('their chats draw the latest messages first', () => {
  for (const file of ['app/telegram-chat.tsx', 'components/msg-chat.tsx']) {
    const source = read(file);
    assert.match(source, /const drawn = latestOf\(messages, useFirstPaint\(/, file);
    assert.match(source, /\{drawn\.map\(\(m, i\) => \(/, file);
    assert.doesNotMatch(source, /\{messages\.map\(\(m, i\) => \(/, file);
  }
  // «Older messages» only once all of them are drawn.
  assert.match(read('app/telegram-chat.tsx'), /messages\.length > 0 && drawn\.length === messages\.length && !older\.current\.done \?/);
});

test('the log notes their engines in states only', () => {
  const source = read('lib/debug-log-plus.ts');
  // Telegram: its sign-in step's kind and its connection, never the phone, code or hint the step holds.
  assert.match(source, /return \{ auth: word\(state\.auth\.kind\), net: word\(state\.connection\) \};/);
  assert.doesNotMatch(source, /auth\.(phone|hint|link)|status:\s*state\.status|state\.(chats|messages|users)/);
  assert.match(source, /error: state\.status \? 'yes' : 'no'/);
  const layout = read('app/_layout.tsx');
  assert.match(layout, /const unlog = watchTelegramLog\(\);/);
  assert.match(layout, /const unlog = watchMsgLog\(on\);/);
});
