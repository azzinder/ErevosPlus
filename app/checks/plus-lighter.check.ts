// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+'s part of the lighter app and of the log for testing: its networks start by their place
// among those on, its chats draw the latest messages first, and its engines are noted without a
// word of what they hold. R8 keeps its engines whole, and lyrebird stays compressed in its APK.
// Its network chats draw their bubbles as tiles, with the tiles' inks.
// Their photos come as a quiet box of their size, without words, until drawn (#222).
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
    assert.match(source, /const drawn = latestOf\(windowed, useFirstPaint\(/, file);
    assert.match(source, /\{drawn\.map\(\(m, i\) => \(/, file);
    assert.doesNotMatch(source, /\{messages\.map\(\(m, i\) => \(/, file);
  }
  // «Older messages» only once all of them are drawn.
  // «Older messages» while some are not drawn, or Telegram may have more: always a way up without a scroll.
  assert.match(read('app/telegram-chat.tsx'), /messages\.length > 0 && drawn\.length === windowed\.length && \(start > 0 \|\| !older\.current\.done\) \?/);
  assert.match(read('components/msg-chat.tsx'), /\{start > 0 && drawn\.length === windowed\.length \? <TextButton title=\{t\('Older messages'\)\} onPress=\{drawMore\} \/> : null\}/);
});

test('their chats draw a page of the thread, more as it is scrolled up, and redraw only what changed (his 12-14)', () => {
  for (const file of ['app/telegram-chat.tsx', 'components/msg-chat.tsx']) {
    const s = read(file);
    // Their page is Erevos+'s own (lib/thread-plus.ts): Erevos's chat has one list and no pages (lib/chat-screen holds none).
    assert.match(s, /import \{ THREAD_PAGE \} from '\.\.\/lib\/thread-plus';/, file);
    // From a first message (not a count), the latest THREAD_PAGE at first.
    assert.match(s, /const fromAt = from\?\.chat === \w+ \? messages\.findIndex\(\(m\) => m\.id === from\.id\) : -1;/, file);
    assert.match(s, /const windowed = start > 0 \? messages\.slice\(start\) : messages;/, file);
    // Never fewer than the latest page: older ones come after the first were drawn (the chat's own opening) are drawn too.
    assert.match(s, /const start = fromAt >= 0 \? Math\.min\(fromAt, latest\) : latest;/, file);
    assert.match(s, /setFrom\(\{ chat: \w+, id: messages\[Math\.max\(0, start - THREAD_PAGE\)\]\.id \}\);/, file);
    // More only while going up near the start: not as the chat opens at its top.
    assert.match(s, /const up = [\w.]+ !== null && y < [\w.]+;/, file);
    assert.match(s, /if \(y < 40 && up\) /, file);
  }
  const tg = read('app/telegram-chat.tsx');
  // Telegram: those not read are drawn at first; what is in view keeps its place (useNetworkThread on what is drawn).
  assert.match(tg, /Math\.max\(THREAD_PAGE, \(chat\?\.unread \?\? 0\) \+ 10\)/);
  assert.match(tg, /useNetworkThread\(\{\n\s+\/\/[^\n]*\n\s+list: windowed,/);
  // All drawn: Telegram's older ones, then drawn from the first.
  assert.match(tg, /async function loadOlder\(\) \{\n\s+if \(drawMore\(\)\) return;/);
  assert.match(tg, /const first = telegramNow\(where\)\.state\?\.messages\[chatId\]\?\.\[0\];\n\s+if \(first\) setFrom\(\{ chat: chatId, id: first\.id \}\);/);
  // A message gone to further back is drawn, never fewer than before.
  assert.match(tg, /return drawnFrom >= 0 && drawnFrom <= at \? now : \{ chat: chatId, id: all\[Math\.max\(0, at - THREAD_PAGE \/ 2\)\]\.id \};/);
  const msg = read('components/msg-chat.tsx');
  // Signal, Session, Messenger: what was in view stays, moved by what came above; the quote looked up once; lines memo.
  assert.match(msg, /view\.current\.y = Math\.max\(0, before\.y \+ height - before\.tall\);/);
  assert.match(msg, /setTimeout\(\(\) => \{\n\s+if \(keep\.current === kept\) keep\.current = null;\n\s+\}, 1000\);/);
  assert.match(msg, /quoted=\{m\.replyTo \? \(byId\.get\(m\.replyTo\.id\) \?\? null\) : null\}/);
  assert.doesNotMatch(msg, /messages\.find\(\(x\) => x\.id === m\.replyTo/);
  assert.match(msg, /const Bubble = memo\(\n\s+BubbleView,\n\s+\(a, b\) => a\.service === b\.service && a\.message === b\.message && a\.group === b\.group && a\.mark === b\.mark && a\.them === b\.them && a\.quoted === b\.quoted,\n\);/);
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
    assert.match(code, /softBubble\(look\.bubbles, colors, mine, look\.chatView\)/, file);
    assert.match(code, /<BubbleInks mine=\{mine\}>/, file);
    assert.doesNotMatch(code, /accentText/, file);
  }
  // A chosen Telegram message keeps its mark over the tile's own edge.
  assert.match(read('components/telegram-bubble.tsx'), /softBubble\(look\.bubbles, colors, mine, look\.chatView\),\n(?:.*\n){1,3}?\s+selected \? \{ borderWidth: 2, borderColor: colors\.primary \} : null,/);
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
  assert.match(tg, /\{writer && !flat \? \(/);
  assert.match(read('app/telegram-chat.tsx'), /them=\{chat\.title\}/);
  const msg = read('components/msg-chat.tsx');
  assert.match(msg, /\{clear \? <ClearWhoLine who=\{mine \? t\('You'\) : \(group && message\.name\) \|\| them\} when=\{time\} where=\{msgWhere\(mark\)\} \/> : null\}/);
  assert.match(msg, /them=\{chat\?\.name \?\? ''\}/);
  // In Clear view ours starts at the left as theirs, with its line above it there too.
  for (const code of [tg, msg]) {
    assert.match(code, /const flat = clear \|\| thread;\n  const right = mine && !flat;/);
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

test('each person has a colour of their own in the Telegram, Signal, Session and Messenger groups (#184)', () => {
  const tg = read('components/telegram-bubble.tsx');
  assert.match(tg, /writer && !flat && !mine \? \{ borderLeftWidth: PERSON_EDGE, borderLeftColor: personInk\(String\(message\.sender\), colors\) \} : null,/);
  assert.match(tg, /<Text variant="caption" color=\{personInk\(String\(message\.sender\), colors\)\} numberOfLines=\{1\} style=\{\{ fontWeight: '700' \}\}>/);
  const msg = read('components/msg-chat.tsx');
  assert.match(msg, /group && !mine && !flat \? \{ borderLeftWidth: PERSON_EDGE, borderLeftColor: personInk\(message\.sender, colors\) \} : null/);
  assert.match(msg, /<Text variant="caption" color=\{personInk\(message\.sender, colors\)\} style=\{\{ fontWeight: '700' \}\}>/);
});

test('Signal says «New device» when a safety number changes, until it is taken in (#187)', async () => {
  const { isKeyNote, keyChangeOf, checkedKeyChanges, withKeyChange, MAX_KEY_CHANGES } = await import('../lib/signal-device');
  assert.equal(isKeyNote('sg:info:1700000000000:1b2c'), true);
  assert.equal(isKeyNote('sg:1700000000000:1b2c'), false);
  const event = { type: 'message', message: { thread: '42', id: 'sg:info:1700000000000:1b2c', name: 'Ada', ms: 1700000000000, mine: false, text: 'x' } };
  assert.deepEqual(keyChangeOf(event), { key: '42', at: 1700000000000, name: 'Ada' });
  // Any other message, any other event, and a line with no chat tell of none.
  assert.equal(keyChangeOf({ type: 'message', message: { thread: '42', id: 'sg:1:2', ms: 5 } }), null);
  assert.equal(keyChangeOf({ type: 'thread', thread: { key: '42' } }), null);
  assert.equal(keyChangeOf({ type: 'message', message: { id: 'sg:info:1:2', ms: 5 } }), null);
  assert.equal(keyChangeOf(null), null);
  // A name is cut; the newest change of a chat stays.
  assert.equal(keyChangeOf({ ...event, message: { ...event.message, name: 'n'.repeat(500) } })!.name.length, 80);
  let all = withKeyChange({}, '42', { at: 1, name: 'Ada' });
  all = withKeyChange(all, '7', { at: 2, name: '' });
  all = withKeyChange(all, '42', { at: 3, name: 'Ada' });
  assert.deepEqual(all, { '7': { at: 2, name: '' }, '42': { at: 3, name: 'Ada' } });
  for (let i = 0; i < MAX_KEY_CHANGES + 5; i += 1) all = withKeyChange(all, `c${i}`, { at: 10 + i, name: '' });
  assert.equal(Object.keys(all).length, MAX_KEY_CHANGES);
  assert.equal(all['42'], undefined);
  // Read back: only what is a chat with a time.
  assert.deepEqual(checkedKeyChanges({ '42': { at: 3, name: 'Ada' }, 'a b': { at: 3 }, x: { at: 'y' }, y: { at: -1 }, z: null }), { '42': { at: 3, name: 'Ada' } });
  assert.deepEqual(checkedKeyChanges([1, 2]), {});
  const { checkedMsgOwnData } = await import('../lock/msg-own-data');
  assert.deepEqual(checkedMsgOwnData({}).signalNew, {});
  assert.deepEqual(checkedMsgOwnData({ signalNew: { '42': { at: 3, name: 'Ada' } } }).signalNew, { '42': { at: 3, name: 'Ada' } });
  // Kept encrypted with the space as it comes, said over the messages, and gone on «It was them».
  const store = read('lib/messenger-store.ts');
  assert.match(store, /if \(service === 'signal'\) keyChanged\(event\);/);
  assert.match(store, /signalNew = withKeyChange\(signalNew, change\.key, \{ at: change\.at, name: change\.name \}\);\n  if \(ownKey\) void saveMsgOwn\(ownKey, ownData\(\)\)/);
  assert.match(store, /const event = service === 'signal' \? keyNoteSaid\(readJson\(json\)\) : readJson\(json\);/);
  const msg = read('components/msg-chat.tsx');
  assert.match(msg, /const keyChange = service === 'signal' && key \? signalNewOf\(key\) : null;/);
  assert.match(msg, /\{'⛨ ' \+ t\('New device'\)\}/);
  assert.match(msg, /<TextButton title=\{t\('It was them'\)\} onPress=\{\(\) => void signalNewSeen\(key\)\.catch\(fail\)\} \/>/);
  assert.match(msg, /if \(isKeyNote\(message\.id\)\) \{/);
});

test('in a Thread the Telegram, Signal, Session and Messenger chats are lines of it too', () => {
  const tg = read('components/telegram-bubble.tsx');
  assert.match(tg, /const thread = threadOn\(look\);/);
  assert.match(tg, /<InThread on=\{thread\} at=\{message\.date \* 1000\} mine=\{mine\} who=\{mine \? t\('You'\) : writer \|\| them \|\| ''\} whoColor=\{writer && !mine \? personInk\(String\(message\.sender\), colors\) : undefined\} onLongPress=\{selecting \? onSelect : onMenu\}>/);
  // Where ours is, in words, as the column at the left has the time.
  assert.match(tg, /\? \[thread \? telegramWhere\(message, group, read\) : '', message\.edited \? t\('Edited'\) : ''/);
  // Measured around the row, so a jump to a message lands on its whole line.
  assert.match(tg, /<View onLayout=\{onLayout\}>\n    <InThread /);
  const msg = read('components/msg-chat.tsx');
  assert.match(msg, /const thread = threadOn\(look\);/);
  assert.match(msg, /<InThread on=\{thread\} at=\{message\.ms\} mine=\{mine\} who=\{mine \? t\('You'\) : \(group && message\.name\) \|\| them\} whoColor=\{group && !mine \? personInk\(message\.sender, colors\) : undefined\} onLongPress=\{onMenu\}>/);
  assert.match(msg, /\{\[thread \? msgWhere\(mark\) : '', message\.edited \? t\('Edited'\) : ''\]\.filter\(Boolean\)\.join\('  ·  '\)\}/);
});

test('the portable Windows Erevos+ is a zip, its Signal key sealed with its passphrase', () => {
  const main = read('../desktop/main.js');
  // Never Windows' key of the account: with the passphrase's key, as its keystore.
  assert.match(main, /if \(store === 'passphrase'\) return Buffer\.concat\(\[Buffer\.from\('V1:'\), Buffer\.from\(vault\.seal\(vaultKey, name, bytes\.toString\('utf8'\)\), 'utf8'\)\]\);/);
  assert.match(main, /if \(tag === 'V1:'\) \{\n      if \(!vaultKey\) throw new Error\('The portable app is locked\.'\);\n      return Buffer\.from\(vault\.open\(vaultKey, name, sealed\.subarray\(3\)\.toString\('utf8'\)\), 'utf8'\);/);
  // Its own name and folder, portable or not; the lock's words say Erevos+.
  assert.match(main, /app\.setName\(EDITION\.NAME\);/);
  assert.match(main, /app\.setPath\('userData', path\.join\(app\.getPath\('appData'\), EDITION\.FOLDER\)\);/);
  assert.match(main, /words: editionWords\(unlockWords\(unlockLang\(\)\)\)/);
  // Telegram's and the engines' leftovers still go at each start.
  assert.match(main, /vaultKey\?\.fill\(0\);\n  \}\);\n(?:.*\n){2}  dropTelegramLeft\(\);\n  dropEnginesLeft\(\);/);
  assert.doesNotMatch(read('../desktop/set-edition.mjs'), /build\.portable/);
  // Each sealed key bound to its own file's name: one put in another's place does not open.
  const engines = read('../desktop/engines.js');
  assert.match(engines, /this\.keyring\.open\(fs\.readFileSync\(file\), `engine-key:\$\{service\}\/store\.key`\)/);
  assert.match(engines, /this\.keyring\.seal\(Buffer\.from\(key\.toString\('hex'\), 'utf8'\), `engine-key:\$\{service\}\/store\.key`\)/);
  assert.match(engines, /this\.keyring\.open\(fs\.readFileSync\(file\), 'engine-key:signal\/db\.key'\)/);
  assert.match(engines, /this\.keyring\.seal\(Buffer\.from\(hex, 'utf8'\), 'engine-key:signal\/db\.key'\)/);
  // Its note in the zip names Erevos+ (set-edition.mjs rewrites it as the edition is set).
  assert.match(read('../desktop/set-edition.mjs'), /writeFileSync\(portable, named\(readFileSync\(portable, 'utf8'\)\)\);/);
  const flow = read('../.github/workflows/erevosgram.yml');
  assert.match(flow, /npx electron-builder --win nsis --x64 --publish never/);
  assert.match(flow, /7z a -tzip -mx=9 \.\.\/desktop\/dist\/part-portable-windows\.zip "Erevos\+"/);
  assert.match(flow, /grep -q "SMOKE OK core=true secrets=passphrase" smoke-portable\.log/);
  assert.match(flow, /test -f "portable\/Erevos\+\/data\/erevos-version\.json"/);
  assert.match(flow, /cp desktop\/dist\/erevos-plus-windows-x64-setup\.exe desktop\/dist\/part-portable-windows\.zip desktop\/dist\/part-portable-data\.zip up\//);
  assert.doesNotMatch(flow, /windows-x64-portable\.zip/);
  assert.doesNotMatch(flow, /portable\.exe/);
  assert.match(flow, /grep -q 'Erevos\+\.exe' "portable\/Erevos\+\/PORTABLE\.txt"/);
  assert.match(flow, /::error::The portable app wrote outside its data folder/);
});

test('the portable Erevos+ is one stick for Windows and Linux, and updates itself as Erevos+', () => {
  // The stick's zip: the Windows part with the AppImage beside it, named Erevos+ (scripts/portable-zip.sh).
  const flow = read('../.github/workflows/erevosgram.yml');
  assert.match(flow, /  desktop-portable:\n    needs: \[desktop-linux, desktop-windows\]/);
  assert.match(flow, /      EREVOS_APP: Erevos\+\n/);
  assert.match(flow, /scripts\/portable-zip\.sh parts\/part-portable-windows\.zip parts\/erevos-plus-linux-x86_64\.AppImage erevos-plus-portable-x64\.zip/);
  assert.match(flow, /scripts\/portable-zip\.sh --smoke erevos-plus-portable-x64\.zip parts\/part-portable-data\.zip/);
  assert.match(flow, /needs: \[apk, web, tdjson, engines, session-engine, desktop-linux, desktop-windows, desktop-portable\]/);
  assert.match(flow, /needs\.desktop-portable\.result == 'success'/);
  assert.match(flow, /name: erevosplus-portable\n          path: desktop-files/);
  const zip = read('../scripts/portable-zip.sh');
  assert.match(zip, /app=\$\{EREVOS_APP:-Erevos\}/);
  assert.doesNotMatch(zip.replace(/^#.*$/gm, ''), /Erevos\.(exe|AppImage)/);
  // The update asks Erevos+'s web app's server for the signed list, and takes Erevos+'s zip, folder and files.
  const update = read('../desktop/portable-update.js');
  assert.match(update, /const WEB = EDITION\.PLUS \? 'https:\/\/erevosplus-web\.lphl\.nekten\.eu' : 'https:\/\/erevos-web\.lphl\.nekten\.eu';/);
  assert.match(update, /const FILE = EDITION\.PLUS \? 'erevos-plus-portable-x64\.zip' : 'erevos-portable-x64\.zip';/);
  assert.match(update, /const APP = EDITION\.NAME;/);
  assert.doesNotMatch(update.replace(/^\s*(\/\/|\*|\/\*\*).*$/gm, ''), /'Erevos|Erevos\.(exe|AppImage)/);
  // The lock's words of a newer data folder say Erevos+ too.
  assert.match(read('../desktop/main.js'), /version: newer \?\? app\.getVersion\(\), words: editionWords\(unlockWords\(unlockLang\(\)\)\)/);
});

test('#207 in the network chats: in a Thread the whole line is held for the message\'s menu', () => {
  for (const file of ['components/telegram-bubble.tsx', 'components/msg-chat.tsx']) {
    const tags = read(file).match(/<InThread[^>]*>/g) ?? [];
    assert.ok(tags.length > 0, file);
    for (const tag of tags) assert.match(tag, /onLongPress=/, `${file}: ${tag}`);
  }
});

test('#215 the Telegram, Signal, Session and Messenger chats open in the computer\'s pane beside the list', async () => {
  const { paneRouteOf } = await import('../lib/pane-paths');
  for (const path of ['/telegram-chat', '/signal-chat', '/session-chat', '/messenger-chat']) {
    assert.deepEqual(paneRouteOf(`${path}?key=abc`), { path, params: { key: 'abc' } });
  }
  const index = read('app/index.tsx');
  assert.match(index, /if \(path === '\/telegram-chat'\) return <TelegramChatScreen \/>;/);
  for (const service of ['signal', 'session', 'messenger']) assert.match(index, new RegExp(`if \\(path === '/${service}-chat'\\) return <MsgChatScreen service="${service}" />;`));
  // Messenger in its case opens there, never in the pane.
  assert.match(index, /if \(row\.network === 'messenger' && msgCaseOnly\('messenger'\)\) return undefined;/);
  // The screens read what they show from the pane, and back closes it.
  for (const file of ['app/telegram-chat.tsx', 'components/msg-chat.tsx']) {
    const code = read(file);
    assert.doesNotMatch(code, /useLocalSearchParams|router\.back\(\)/, file);
    assert.match(code, /useScreenParams</, file);
    assert.match(code, /useScreenBack\(\)/, file);
  }
  // A person tapped in a Telegram group opens over the group on a phone, so back comes back to it;
  // only in the pane does it take the group's place.
  assert.match(read('app/telegram-chat.tsx'), /if \(inPane\) go\(`\/telegram-chat\?\$\{new URLSearchParams\(params\)\.toString\(\)\}`\);\n\s+else router\.push\(\{ pathname: '\/telegram-chat', params \}\);/);
});

test('#222 a photo in a network chat comes as a quiet box of its size, with no words that flash by', () => {
  const file = read('components/network-file.tsx');
  // Telegram's (and Matrix's, XMPP's) photo fetched by itself: no name, buttons or «Fetching…» while it comes.
  assert.match(file, /if \(auto && image && !bytes && !note && !slow\) return <View style=\{\{ width: 240, height: 240 \/ ratio, borderRadius: radius\.sm, backgroundColor: quiet \}\} accessibilityLabel=\{t\('Photo'\)\} \/>;/);
  const msg = read('components/msg-chat.tsx');
  // Signal's, Session's and Messenger's: no «Through Tor…», and the box behind the photo until it is drawn.
  assert.doesNotMatch(msg, /t\('Through Tor…'\)/);
  assert.match(msg, /if \(!uri\)\n\s+return \(\n\s+<View style=\{\{ width: 220, height, borderRadius: 8, backgroundColor: quiet, alignItems: 'center', justifyContent: 'center' \}\} accessibilityLabel=\{label\}>/);
  assert.match(msg, /style=\{\{ width: 220, height, borderRadius: 8, backgroundColor: quiet \}\} resizeMode="cover"/);
  // A slow one (the VPN down, a cut network) gets its words back after a few seconds, not a grey box for ever.
  assert.match(file, /export const QUIET_MS = 3000;/);
  assert.match(file, /const timer = setTimeout\(\(\) => setSlow\(true\), QUIET_MS\);/);
  assert.match(msg, /const timer = setTimeout\(\(\) => setSlow\(true\), QUIET_MS\);/);
  assert.match(msg, /\{slow \? \(\n\s+<Text variant="caption" tone="muted">\n\s+\{t\('Fetching…'\)\}/);
});

test('#222 Telegram, Signal, Session and Messenger chats open with the same staircase as every chat', () => {
  const tg = read('app/telegram-chat.tsx');
  assert.match(tg, /const rise = useListRise\(id, drawn\.length > 0\);/);
  // The day and the message rise at their step; the message's place in the thread comes from its Arrive (useLifted).
  assert.match(tg, /<Arrive order=\{drawn\.length - 1 - i\} rise=\{rise\}>\n\s+<DayMark at=\{m\.date \* 1000\} \/>/);
  assert.match(tg, /<Arrive order=\{drawn\.length - 1 - i\} rise=\{rise\} onLayout=\{place\(String\(m\.id\)\)\}>\n\s+<Bubble/);
  assert.doesNotMatch(tg, /^\s+onLayout=\{place\(String\(m\.id\)\)\}\n\s+\/>/m);
  const msg = read('components/msg-chat.tsx');
  assert.match(msg, /const rise = useListRise\(`\$\{service\}:\$\{key\}`, drawn\.length > 0\);/);
  assert.match(msg, /<Arrive order=\{drawn\.length - 1 - i\} rise=\{rise\}>\n\s+<DayMark at=\{m\.ms\} \/>/);
  assert.match(msg, /<Arrive order=\{drawn\.length - 1 - i\} rise=\{rise\}>\n\s+<Bubble service=\{service\}/);
});
