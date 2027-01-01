// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Files in Telegram, Signal, Session and Messenger in the log for testing (lib/debug-log.ts
// noteFile): when each started, how it ended and roughly how big it was, with pretend engines.
// Telegram answers before a file went, so its end is the update that says so, in whatever order the
// two come. Never a file's name, nor an engine's own words, which may hold it; nothing of a hidden
// chat's. Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { countBusy, takeBusy } from '../lib/busy';
import { debugLogEntries, debugLogHidden, openDebugLog, setDebugLog } from '../lib/debug-log';
import { randomBytes } from '../lib/crypto';
import { newKey } from '../lib/store-key';
import { messengerMedia, msgFetched, msgSendFile, setMessengerNative } from '../lib/messenger-store';
import { FilesGoing, sizeSent } from '../lib/telegram-files-going';
import { showWhere } from '../lib/network-place';
import { closeTelegramPlaces, followTelegramPlaces, runTelegram, setTelegramNative, stopTelegram, telegramBegin, telegramNow, telegramSendFile, telegramSendVoice, type TelegramNativeLike } from '../lib/telegram-store';
import { setCurrentSpace } from '../lock/keys';
import { hiddenHolder } from '../lock/sealed-file';
import { checkedTelegram, saveTelegram } from '../lock/telegram-data';
import { files } from './files-memory';

const settle = (ms = 30) => new Promise((resolve) => setTimeout(resolve, ms));
const said = () =>
  debugLogEntries()
    .filter(([, area]) => area === 'file')
    .map(([, , what, more]) => `${what} ${more ?? ''}`.replace(/ms=\d+/, 'ms=0'));

/** Runs `run` in a space of its own with the log on. */
async function logged(run: () => Promise<void>): Promise<void> {
  files.clear();
  setCurrentSpace(0, newKey(randomBytes));
  const close = openDebugLog();
  await settle();
  try {
    await setDebugLog(true);
    await run();
  } finally {
    close();
    setCurrentSpace(null);
  }
}

const answer = (id: number, size: number) => ({ '@type': 'message', id, chat_id: 7, content: { '@type': 'messageDocument', document: { document: { id: 1, size } } } });
const went = (id: number) => ({ '@type': 'updateMessageSendSucceeded', message: { id: id + 1000, chat_id: 7 }, old_message_id: id });

test('a file to Telegram ends when Telegram says it went, not when it answers', async () => {
  await logged(async () => {
    const going = new FilesGoing();
    await going.send(async () => answer(5, 3_000_000), true);
    assert.deepEqual(said(), ['up-start net=telegram']);
    going.take({ '@type': 'updateNewMessage', message: { id: 5, chat_id: 7 } });
    going.take(went(6));
    assert.equal(said().length, 1, 'another message’s end is not its');
    going.take(went(5));
    going.take(went(5));
    assert.deepEqual(said(), ['up-start net=telegram', 'up-end net=telegram size=to-10m ms=0 outcome=ok']);
  });
});

test('one that Telegram ends before its answer is here, fails, is deleted, or is left as Telegram stops', async () => {
  await logged(async () => {
    const going = new FilesGoing();
    await going.send(async () => {
      going.take(went(5));
      return answer(5, 200);
    }, true);
    assert.deepEqual(said().slice(1), ['up-end net=telegram size=to-100k ms=0 outcome=ok']);
    await going.send(async () => answer(8, 200), true);
    going.take({ '@type': 'updateMessageSendFailed', message: { id: 8, chat_id: 7 }, old_message_id: 8, error: { code: 400, message: 'cannot read letter to maria' } });
    assert.deepEqual(said().slice(3), ['up-end net=telegram size=to-100k ms=0 outcome=failed code=400']);
    await going.send(async () => answer(9, 200), true);
    going.take({ '@type': 'updateDeleteMessages', chat_id: 7, message_ids: [9], is_permanent: false });
    assert.equal(said().length, 5, 'one let go of from Telegram’s memory is still on its way');
    going.take({ '@type': 'updateDeleteMessages', chat_id: 7, message_ids: [9], is_permanent: true });
    assert.match(said()[5], /outcome=gone$/);
    await going.send(async () => answer(10, 200), true);
    going.stop();
    going.take(went(10));
    assert.match(said()[7], /outcome=stopped$/);
    assert.equal(said().length, 8);
    // Refused at once: the error goes on to the screen, and the log has none of its words.
    await assert.rejects(going.send(() => Promise.reject(new Error('cannot read letter to maria')), true), /maria/);
    assert.deepEqual(said().slice(8), ['up-start net=telegram', 'up-end net=telegram ms=0 outcome=failed why=error']);
    assert.ok(!JSON.stringify(debugLogEntries()).includes('maria'));
  });
});

test('nothing is noted of a hidden place’s Telegram, nor of what began with hidden chats open', async () => {
  await logged(async () => {
    const going = new FilesGoing();
    await going.send(async () => answer(5, 200), false);
    going.take(went(5));
    debugLogHidden(true);
    await going.send(async () => answer(6, 200), true);
    debugLogHidden(false);
    going.take(went(6));
    assert.deepEqual(said(), []);
  });
});

test('the size is read from each kind of message Telegram answers with', () => {
  const file = (size: number) => ({ id: 1, size });
  assert.equal(sizeSent({ content: { photo: { sizes: [{ photo: file(10) }, { photo: file(900) }] } } }), 900);
  assert.equal(sizeSent({ content: { video: { video: { id: 1, size: 0, expected_size: 70 } } } }), 70);
  assert.equal(sizeSent({ content: { voice_note: { voice: file(30) } } }), 30);
  assert.equal(sizeSent({ content: { sticker: { sticker: file(40) } } }), 40);
  for (const none of [{}, { content: {} }, { content: { document: {} } }, { content: { text: { text: 'x' } } }]) assert.equal(sizeSent(none), null);
});

test('the space’s Telegram notes the files and voice messages it sends, and what reading its updates took', async () => {
  await logged(async () => {
    let listener: ((e: { slot: string; updates: string[] }) => void) | null = null;
    let slot = '';
    let next = 20;
    const emit = (...updates: unknown[]) => listener?.({ slot, updates: updates.map((u) => JSON.stringify(u)) });
    setTelegramNative({
      async open(s: string) {
        slot = s;
        setTimeout(() => emit({ '@type': 'updateAuthorizationState', authorization_state: { '@type': 'authorizationStateReady' } }), 1);
      },
      async send(_: string, text: string) {
        const asked = JSON.parse(text) as { '@type': string };
        return JSON.stringify(asked['@type'] === 'sendMessage' ? answer(next++, 2_000_000) : { '@type': 'ok' });
      },
      close: async () => undefined,
      wipe: async () => undefined,
      addListener(event: string, l: never) {
        if (event === 'onUpdates') listener = l;
        return { remove: () => undefined };
      },
    } as unknown as TelegramNativeLike);
    try {
      runTelegram();
      await settle();
      await telegramBegin();
      await settle();
      assert.equal(telegramNow('space').state?.auth.kind, 'ready');
      await telegramSendFile(7, '/cache/letter to maria.pdf', 'document');
      await telegramSendVoice(7, { path: '/cache/v.ogg', seconds: 2, waveform: '' });
      assert.deepEqual(said(), ['up-start net=telegram', 'up-start net=telegram']);
      countBusy(true);
      emit(...Array.from({ length: 3000 }, (_, i) => ({ '@type': 'updateUser', user: { id: i + 1, first_name: 'x'.repeat(200) } })), went(20));
      assert.ok((takeBusy().data ?? 0) > 0, 'reading its updates is counted');
      countBusy(false);
      assert.deepEqual(said().slice(2), ['up-end net=telegram size=to-10m ms=0 outcome=ok']);
      stopTelegram();
      assert.match(said()[3], /outcome=stopped$/);
      assert.ok(!JSON.stringify(debugLogEntries()).includes('maria'));
    } finally {
      stopTelegram();
      setTelegramNative(null);
    }
  });
});

test('the Telegram of hidden chats notes nothing of the files it sends, even with nothing else holding the log back', async () => {
  const listeners: ((e: { slot: string; updates: string[] }) => void)[] = [];
  const opened: string[] = [];
  setTelegramNative({
    async open(slot: string) {
      opened.push(slot);
      setTimeout(() => listeners.forEach((l) => l({ slot, updates: [JSON.stringify({ '@type': 'updateAuthorizationState', authorization_state: { '@type': 'authorizationStateReady' } })] })), 1);
    },
    send: async (_: string, text: string) => JSON.stringify((JSON.parse(text) as { '@type': string })['@type'] === 'sendMessage' ? answer(5, 200) : { '@type': 'ok' }),
    close: async () => undefined,
    wipe: async () => undefined,
    addListener(event: string, l: never) {
      if (event === 'onUpdates') listeners.push(l);
      return { remove: () => undefined };
    },
  } as unknown as TelegramNativeLike);
  try {
    await logged(async () => {
      const placeKey = newKey(randomBytes);
      await saveTelegram(0, placeKey, checkedTelegram({ account: true }), hiddenHolder(1));
      runTelegram();
      followTelegramPlaces(0, [{ pocket: 1, key: placeKey }], 1);
      const gone = showWhere('place');
      try {
        for (let i = 0; i < 100 && telegramNow('place').state?.auth.kind !== 'ready'; i++) await settle(5);
        assert.equal(telegramNow('place').state?.auth.kind, 'ready');
        // Its screen on top, and the log not told of hidden chats: only whose account it is keeps it out.
        await telegramSendFile(7, '/cache/letter to maria.pdf', 'document');
        await telegramSendVoice(7, { path: '/cache/v.ogg', seconds: 2, waveform: '' });
        listeners.forEach((l) => l({ slot: opened[0], updates: [JSON.stringify(went(5))] }));
        assert.deepEqual(said(), []);
      } finally {
        gone();
      }
    });
  } finally {
    closeTelegramPlaces();
    stopTelegram();
    setTelegramNative(null);
  }
});

test('Signal, Session and Messenger note a file they send, and Messenger one it fetches', async () => {
  await logged(async () => {
    let refuse = false;
    setMessengerNative({
      async open() {},
      async call(_: string, op: string) {
        return JSON.stringify(refuse && op !== 'loggedIn' ? { error: 'open letter to maria: no such file' } : { ok: true });
      },
      addListener: () => ({ remove: () => undefined }),
      setCallTexts: () => undefined,
      setCallsOff: () => undefined,
    } as never);
    const fetchBefore = globalThis.fetch;
    try {
      for (const service of ['signal', 'session', 'messenger'] as const) await msgSendFile(service, '11', '/out/letter', 150_000, 'application/pdf', 'letter to maria.pdf');
      assert.deepEqual(
        said(),
        ['signal', 'session', 'messenger'].flatMap((net) => [`up-start net=${net} size=to-1m`, `up-end net=${net} size=to-1m ms=0 outcome=ok`]),
      );
      refuse = true;
      await assert.rejects(msgSendFile('signal', '11', '/out/letter', 10, 'application/pdf'), /maria/);
      await assert.rejects(messengerMedia('https://example.org/a', '/cache/a'), /maria/);
      assert.deepEqual(said().slice(6), ['up-start net=signal size=to-100k', 'up-end net=signal size=to-100k ms=0 outcome=failed why=error', 'down-start net=messenger', 'down-end net=messenger ms=0 outcome=failed why=error']);
      globalThis.fetch = (async () => new Response(new Uint8Array(3))) as typeof fetch;
      assert.equal((await msgFetched('messenger', 'https://example.org/a')).length, 3);
      globalThis.fetch = (async () => new Response('', { status: 404 })) as typeof fetch;
      await assert.rejects(msgFetched('messenger', 'https://example.org/a'));
      assert.deepEqual(said().slice(10), ['down-start net=messenger', 'down-end net=messenger size=to-100k ms=0 outcome=ok', 'down-start net=messenger', 'down-end net=messenger ms=0 outcome=failed why=error']);
      assert.ok(!JSON.stringify(debugLogEntries()).includes('maria'));
    } finally {
      globalThis.fetch = fetchBefore;
      setMessengerNative(null);
    }
  });
});

test('the chat screens of the four count their drawing where their state is', () => {
  const read = (path: string) => readFileSync(new URL(path, import.meta.url), 'utf8');
  assert.match(read('../app/telegram-chat.tsx'), /function TelegramChat\(\) \{\n {2}useDrawCounted\(\);/);
  assert.match(read('../app/telegram-thread.tsx'), /function ThreadScreen\(\) \{\n {2}useDrawCounted\(\);/);
  assert.match(read('../components/msg-chat.tsx'), /function MsgChat\(\{ service \}: \{ service: MsgService \}\) \{\n {2}useDrawCounted\(\);/);
  // A Telegram file is fetched with a note, but not the small pictures a chat shows by itself.
  assert.ok(read('../components/telegram-bubble.tsx').includes("return notedFile('telegram', 'down', now?.size || null, come, where === 'space' && (asked || (now?.size ?? 0) >= 100_000));"));
});
