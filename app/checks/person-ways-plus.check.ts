// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+'s networks in the one view of a person (#245, lib/person-ways-plus.ts): a Signal,
// Session or Messenger chat shows what the phone has, its latest asked for once without reading
// it; a text goes only past the chat's own warning, its words as that chat sends them, and a chat
// that cannot take it opens with the words. Telegram the same, with its own warning and the
// space's link previews; a Telegram chat locked with its PIN or kept in hidden chats stays out.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { randomBytes } from '../lib/crypto';
import { newKey } from '../lib/store-key';
import { wordsToSend } from '../lib/link-clean';
import { messengerNow, setMessengerNative, startMessenger, stopMessenger } from '../lib/messenger-store';
import { personTimeline, viewKeys, type PersonWay } from '../lib/person-thread';
import { FEW_HERE, msgGuard, NotSentHere, plusPersonWays, tgGuard } from '../lib/person-ways-plus';
import { safestFirst } from '../lib/way-guard';
import { setCurrentSpace } from '../lock/keys';
import { files } from './files-memory';

type Listener = (event: { service: string; json: string }) => void;

function fakeEngines(service: string) {
  let listener: Listener | null = null;
  const calls: { op: string; args: Record<string, unknown> }[] = [];
  const native = {
    available: () => true,
    setInFront: () => undefined,
    open: async () => null,
    close: async () => undefined,
    setCallTexts: () => undefined,
    call: async (_service: string, op: string, json: string) => {
      calls.push({ op, args: JSON.parse(json || '{}') as Record<string, unknown> });
      return JSON.stringify({ ok: op === 'loggedIn' ? true : null });
    },
    addListener: (_event: string, l: Listener) => {
      listener = l;
      return { remove: () => void (listener = null) };
    },
  };
  const emit = (event: Record<string, unknown>) => listener?.({ service, json: JSON.stringify(event) });
  return { native, emit, calls };
}

const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

test('a Signal chat in the one view: its messages, its latest asked once and never read, a text only past its warning', async () => {
  const fake = fakeEngines('signal');
  setMessengerNative(fake.native as never);
  files.clear();
  setCurrentSpace(0, newKey(randomBytes));
  try {
    await startMessenger(['signal']);
    await settle();
    fake.emit({ type: 'thread', thread: { key: 'maria', name: 'Maria', snippet: 'hi', lastMs: 1000, unread: false } });
    fake.emit({ type: 'message', message: { thread: 'maria', id: 'm1', sender: '7', text: 'hi', ms: 1000, mine: false } });
    fake.emit({ type: 'thread', thread: { key: 'old', name: 'Old', snippet: '', lastMs: 900, unread: false, readOnly: true } });
    await settle();
    assert.equal(messengerNow('signal').signedIn, true);

    let gate = false;
    const gated: string[] = [];
    const opened: [string, string, string | undefined][] = [];
    const ways = new Map(
      plusPersonWays({
        telegramGate: async () => true,
        msgGate: async (service, key) => {
          gated.push(`${service}:${key}`);
          return gate;
        },
        open: (href, to, draft) => opened.push([href, to, draft]),
      }),
    );
    assert.deepEqual([...ways.keys()].sort(), ['messenger', 'session', 'signal', 'telegram']);
    const signal = ways.get('signal')!;
    assert.equal(signal.name, 'Signal');
    assert.equal(signal.locked('signal:maria'), false);

    const before = fake.calls.length;
    const shown = await signal.history('signal:maria');
    assert.deepEqual(
      shown.map((m) => [m.id, m.text, m.mine]),
      [['m1', 'hi', false]],
    );
    // Fewer than FEW_HERE here: its latest asked for, as its chat does, once; never marked read.
    assert.ok(FEW_HERE > 1);
    await signal.history('signal:maria');
    await settle();
    const asked = fake.calls.slice(before);
    assert.deepEqual(
      asked.filter((c) => c.op === 'messages').map((c) => c.args),
      [{ thread: 'maria' }],
    );
    assert.equal(asked.some((c) => c.op === 'markRead'), false);
    assert.deepEqual(await signal.history('signal:nobody'), []);
    assert.deepEqual(
      personTimeline([{ key: 'signal:maria', messages: shown }]).map((m) => m.via),
      ['signal'],
    );

    // Stopped at its warning: nothing goes, and the view opens the chat with the words.
    await assert.rejects(signal.send!('signal:maria', 'hello'), NotSentHere);
    assert.deepEqual(gated, ['signal:maria']);
    assert.equal(fake.calls.some((c) => c.op === 'sendText'), false);
    // Gone on from: the words go as the chat sends them.
    gate = true;
    const words = 'see https://example.org/?utm_source=x';
    await signal.send!('signal:maria', words);
    const sent = fake.calls.filter((c) => c.op === 'sendText');
    assert.deepEqual(
      sent.map((c) => c.args),
      [{ thread: 'maria', text: wordsToSend(words) }],
    );
    // A chat a backup brought back, to read only: not even asked, its own chat says so.
    await assert.rejects(signal.send!('signal:old', 'hello'), NotSentHere);
    assert.deepEqual(gated, ['signal:maria', 'signal:maria']);

    // What a contact's card says of each (lib/way-guard.ts): Signal and Session end to end; a
    // Messenger or Telegram chat not here is not known, and says nothing.
    assert.equal(signal.guard!('signal:maria'), 'encrypted');
    assert.equal(ways.get('session')!.guard!('session:05ab'), 'encrypted');
    assert.equal(ways.get('messenger')!.guard!('messenger:9'), null);
    assert.equal(ways.get('telegram')!.guard!('telegram:42'), null);

    signal.open('signal:a b/c', 'words');
    ways.get('telegram')!.open('telegram:42');
    assert.deepEqual(opened, [
      ['/signal-chat?key=a%20b%2Fc', 'signal:a b/c', 'words'],
      ['/telegram-chat?id=42', 'telegram:42', undefined],
    ]);
  } finally {
    await stopMessenger();
    setMessengerNative(null);
    setCurrentSpace(null);
  }
});

test("a contact's card says how each of Erevos+'s chats keeps its messages, never more than the network gives", () => {
  // Telegram: a secret chat end to end; any other, a private chat with ErevosGram encryption too, Telegram's.
  assert.equal(tgGuard('secret'), 'encrypted');
  assert.equal(tgGuard('private'), 'service');
  assert.equal(tgGuard('group'), 'service');
  assert.equal(tgGuard('channel'), 'service');
  assert.equal(tgGuard(undefined), null);
  // Signal and Session always end to end; Messenger by the chat: Meta's encryption, or Meta reads it.
  assert.equal(msgGuard('signal', undefined), 'encrypted');
  assert.equal(msgGuard('session', false), 'encrypted');
  assert.equal(msgGuard('messenger', true), 'meta');
  assert.equal(msgGuard('messenger', false), 'service');
  assert.equal(msgGuard('messenger', undefined), null);
  // Message takes Signal before Messenger, and Messenger's encryption before Telegram's cloud chat.
  const ways = [
    { network: 'telegram', guard: tgGuard('private') },
    { network: 'messenger', guard: msgGuard('messenger', true) },
    { network: 'signal', guard: msgGuard('signal', undefined) },
  ];
  assert.deepEqual(safestFirst(ways).map((way) => way.network), ['signal', 'messenger', 'telegram']);
  // Each way asks its own chat as the phone has it, and the card adds Erevos+'s ways before it asks.
  const code = read('lib/person-ways-plus.ts');
  assert.match(code, /guard: \(key\) => tgGuard\(telegramNow\(\)\.state\?\.chats\[chatIdOf\(key\)\]\?\.type\),/);
  assert.match(code, /guard: \(key\) => msgGuard\(service, messengerNow\(service\)\.threads\[accountOf\(key\)\]\?\.encrypted\),/);
  assert.match(read('components/other-networks.tsx'), /function guardOf\(key: string\): WayGuard \| null \{\n\s+addOwnPersonWays\(\);\n(\s+\/\/.*\n)?\s+addPlusPersonWays\(\);/);
});

test('in the view, a chat of a network that is off or locked is left out; the given one first', () => {
  const ways: Record<string, PersonWay> = {
    telegram: { name: 'Telegram', history: async () => [], locked: (key) => key === 'telegram:2', open: () => undefined },
    signal: { name: 'Signal', history: async () => [], locked: () => false, open: () => undefined },
    messenger: { name: 'Messenger', history: async () => [], locked: () => false, on: () => false, open: () => undefined },
  };
  const person = ['telegram:1', 'telegram:2', 'signal:maria', 'messenger:9'];
  assert.deepEqual(viewKeys('telegram:1', person, (network) => ways[network] ?? null), ['telegram:1', 'signal:maria']);
});

test('Erevos+ adds its networks to the view, gated as their chats, and their chats take the words handed', () => {
  const ways = read('lib/person-ways-plus.ts');
  // Telegram: none kept in hidden chats, none locked with its PIN, only while its module is on.
  assert.match(ways, /locked: \(key\) => telegramLockedChats\(\)\.has\(chatIdOf\(key\)\) \|\| telegramAwayChats\(\)\.has\(chatIdOf\(key\)\)/);
  assert.match(ways, /on: \(\) => moduleOn\('telegram'\)/);
  assert.match(ways, /if \(!\(await screens\.telegramGate\(id\)\)\) throw new NotSentHere\(\);/);
  assert.match(ways, /await telegramSend\(id, wordsToSend\(text\), undefined, previews\);/);
  // Signal, Session, Messenger: only while on, Messenger never in its case.
  assert.match(ways, /on: \(\) => moduleOn\(service\) && !msgCaseOnly\(service\)/);
  // Only what is here is read for the view: never opened, never marked read.
  const code = ways.replace(/\/\*\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
  assert.doesNotMatch(code, /msgOpenChat|msgReadChat|telegramOpenChat|telegramRead|openChat|markRead/);
  const adds = read('components/person-ways-plus.ts');
  assert.match(adds, /telegramGate: \(chatId\) => telegramSendGate\(chatId, 'space'\)/);
  assert.match(adds, /msgGate: msgSendGate/);
  assert.match(adds, /for \(const \[network, way\] of ways\) addPersonWay\(network, way\);/);
  assert.match(read('app/person-chat.tsx'), /addOwnPersonWays\(\);\n\s+addPlusPersonWays\(\);/);
  // The chats take what the view handed them in their field.
  assert.match(read('components/msg-chat.tsx'), /const handed = useSharedWords\(key \? `\$\{service\}:\$\{key\}` : null\);\n\s+const \[draft, setDraft\] = useState\(handed\);/);
  assert.match(read('app/telegram-chat.tsx'), /const sharedTo = hidden !== '1' && !keptHere && Number\.isFinite\(chatId\) \? `telegram:\$\{chatId\}` : null;/);
  // Messenger in its case: its rows stay their own, never folded into a person's row, as the view has none of them.
  const home = read('app/index.tsx');
  assert.match(home, /if \(msgCaseOnly\(service\)\) inCase = \[\.\.\.inCase, \.\.\.its\.filter\(\(row\) => row\.unread > 0\)\];\n\s+else all = mergeRows\(all, its\);/);
  // Joined (by hand and a card's own SMS, #248) before the case's rows come in, never with them.
  const joins = home.indexOf('if (links.length) all = personRows(all, links);');
  assert.ok(joins > 0 && joins < home.indexOf('if (inCase.length) all = mergeRows(all, inCase);'));
  // The same warning as in the chat itself.
  assert.match(read('components/msg-chat.tsx'), /const sendGate = \(\) => msgSendGate\(service, key\);/);
  assert.match(read('components/msg-ip.ts'), /ipGate\(\{ network: SERVICE_NAMES\[service\], act: 'send', of: `\$\{service\}:\$\{key\}`, own: true, reads: serviceReads\(service, key\) \}, \{ label: t\('Account through Tor'\), run: \(\) => msgTorOn\(service, key\) \}\)/);
});
