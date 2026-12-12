// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+'s part of the lighter app and of the log for testing: its networks start by their place
// among those on, its chats draw the latest messages first, and its engines are noted without a
// word of what they hold. R8 keeps its engines whole, and lyrebird stays compressed in its APK.
// Its network chats draw their bubbles as tiles, with the tiles' inks.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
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

test('R8 keeps Erevos+\'s engines whole: TDLib, Messenger\'s Go engine, Session, Signal', () => {
  const plugin = createRequire(import.meta.url)('../plugins/with-plus-keeps.js') as { RULES: string };
  for (const name of ['org.drinkless.tdlib', 'go', 'core', 'network.loki.messenger.libsession_util', 'eu.erevos.messenger']) {
    assert.ok(plugin.RULES.includes(`-keep class ${name}.** { *; }`), name);
  }
  // Session's native side also makes and reads Kotlin's own Pair, Triple and Unit.
  for (const name of ['kotlin.Pair', 'kotlin.Triple', 'kotlin.Unit']) {
    assert.ok(plugin.RULES.includes(`-keep class ${name} { *; }`), name);
  }
  assert.match(read('app.config.js'), /edition === 'plus' \? \[[^\]]*'\.\/plugins\/with-plus-keeps'/);
  // Messenger's Go engine is bound as the Java package `core` (messenger/core).
  assert.match(readFileSync(new URL('../../messenger/core/engine.go', import.meta.url), 'utf8'), /^package core$/m);
});

test('the test APK, too, carries lyrebird compressed', () => {
  const workflow = readFileSync(new URL('../../.github/workflows/erevosgram.yml', import.meta.url), 'utf8');
  assert.match(workflow, /Defl\.\*liblyrebird/);
  assert.doesNotMatch(workflow, /Stored\.\*liblyrebird/);
});

test('Telegram, Messenger, Signal and Session bubbles take the tiles\' inks inside, as the other network chats', () => {
  for (const file of ['components/telegram-bubble.tsx', 'components/msg-chat.tsx']) {
    const code = read(file);
    assert.match(code, /softBubble\(look\.bubbles, colors, mine\)/, file);
    assert.match(code, /<BubbleInks mine=\{mine\}>/, file);
    assert.doesNotMatch(code, /accentText/, file);
  }
  // A chosen Telegram message keeps its mark over the tile's own edge.
  assert.match(read('components/telegram-bubble.tsx'), /softBubble\(look\.bubbles, colors, mine\),\n.*\n\s+selected \? \{ borderWidth: 2, borderColor: colors\.primary \} : null,/);
});

test('in Clear view the network chats say who and when above each message, and where ours is, in words (Κ4)', async () => {
  const { clearWords, telegramWhere, msgWhere } = await import('../lib/clear-plus');
  assert.equal(clearWords('Anna', '15:10', ''), 'Anna, 15:10');
  assert.equal(clearWords('You', '15:12', 'Read by them'), 'You, 15:12. Read by them.');
  assert.equal(clearWords('You', '15:12', 'Not sent.'), 'You, 15:12. Not sent.');
  assert.equal(clearWords('You', '15:12', 'Sending…'), 'You, 15:12. Sending.');
  assert.equal(telegramWhere({ outgoing: false }, false, true), '');
  assert.equal(telegramWhere({ outgoing: true, sending: 'pending' }, false, false), 'Sending…');
  assert.equal(telegramWhere({ outgoing: true, sending: 'failed' }, false, false), 'Not sent.');
  assert.equal(telegramWhere({ outgoing: true }, false, true), 'Read by them');
  // A group says no one's reading: it is sent.
  assert.equal(telegramWhere({ outgoing: true }, true, true), 'Sent');
  assert.deepEqual([msgWhere('read'), msgWhere('got'), msgWhere('sent'), msgWhere(null)], ['Read by them', 'Arrived', 'Sent', '']);
  const tg = read('components/telegram-bubble.tsx');
  assert.match(tg, /\{clear \? <ClearWhoLine who=\{mine \? t\('You'\) : writer \|\| them \|\| ''\}/);
  assert.match(tg, /\{writer && !clear \? \(/);
  assert.match(read('app/telegram-chat.tsx'), /them=\{chat\.title\}/);
  const msg = read('components/msg-chat.tsx');
  assert.match(msg, /\{clear \? <ClearWhoLine who=\{mine \? t\('You'\) : \(group && message\.name\) \|\| them\} when=\{time\} where=\{msgWhere\(mark\)\} \/> : null\}/);
  assert.match(msg, /them=\{chat\?\.name \?\? ''\}/);
  // In Clear view ours starts at the left as theirs, with its line above it there too.
  for (const code of [tg, msg]) {
    assert.match(code, /const right = mine && !clear;/);
    assert.doesNotMatch(code, /alignSelf: mine \?/);
  }
  assert.match(read('components/clear-plus.tsx'), /alignSelf: 'flex-start'/);
  assert.doesNotMatch(read('components/clear-plus.tsx'), /flex-end/);
});

test('Telegram groups and channels and Messenger, Signal and Session groups take the groups\' face shape (#182)', () => {
  const inbox = read('lib/inbox.ts');
  assert.match(inbox, /\.\.\.\(chat\.type === 'group' \|\| chat\.type === 'channel' \? \{ netGroup: true as const \} : \{\}\),/);
  assert.match(inbox, /\.\.\.\(chat\.group \? \{ netGroup: true as const \} : \{\}\),/);
  const row = read('components/chat-row.tsx');
  assert.match(row, /return row\.identity\.startsWith\('group:'\) \|\| row\.netGroup \? look\.groupShape : look\.personShape;/);
  // Their faces drawn from the name in that shape, with the network's short sign at the corner (#200).
  assert.match(row, /<KeyFace identity=\{faceKey\(row\.identity\)\} name=\{faceName\(row\.name\)\} size=\{size\} group=\{!!row\.netGroup\} \/>/);
  assert.match(row, /PLUS_SIGNS: Partial<Record<NonNullable<InboxRow\['network'\]>, string>> = \{ telegram: 'TG', signal: 'SIG', session: 'SES', messenger: 'MSG' \};/);
  assert.match(row, /row\.network \? \(PLUS_SIGNS\[row\.network\] \?\? null\) : null;/);
});
