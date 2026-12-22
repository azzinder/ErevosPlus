// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+'s networks with the storage keys kept in the core, as on Android (lib/store-key.ts): what
// Telegram, Messenger, Signal and Session keep is what the versions before kept, either way, and a
// key the core let go of is never taken for an account signed out.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { after, test } from 'node:test';

import { randomBytes, toHex } from '../lib/crypto';
import { msgNotifyOf, msgSetNotify, setMessengerNative, startMessenger, stopMessenger } from '../lib/messenger-store';
import { keepKey, KeptKey, KeyGoneError, setFileKeys, type StoreKey } from '../lib/store-key';
import { telegramKeys } from '../lib/telegram';
import { runTelegram, setTelegramNative, stopTelegram, telegramNow } from '../lib/telegram-store';
import { setCurrentSpace } from '../lock/keys';
import { checkedMsgOwnData, loadMsgOwn, saveMsgOwn } from '../lock/msg-own-data';
import { loadNetworksBackup, saveNetworksBackup } from '../lock/networks-backup-data';
import { hiddenHolder } from '../lock/sealed-file';
import { checkedTelegram, loadTelegram, saveTelegram } from '../lock/telegram-data';
import { loadTelegramSignIn, saveTelegramSignIn } from '../lock/telegram-sign-in';
import { files } from './files-memory';
import { keepKeysInCore } from './wasm-core';

const skip = keepKeysInCore() ? false : 'the core is not built (node checks/build-core.mjs)';
after(() => setFileKeys(null));

// What the core's own thread does on Android, a while after a space closed: twice, and its keys are gone.
const keysGo = () => {
  const core = createRequire(import.meta.url)(new URL('./.core/erevos_ffi.js', import.meta.url).pathname) as { fileKeysSweep(n: Uint8Array): void };
  for (let i = 0; i < 3; i++) core.fileKeysSweep(new Uint8Array(0));
};
const settle = (ms = 20) => new Promise((resolve) => setTimeout(resolve, ms));
const kept = (bytes: Uint8Array): StoreKey => {
  const key = keepKey(bytes.slice());
  assert.ok(key instanceof KeptKey);
  return key;
};

const SIGNED_IN = checkedTelegram({ account: true, seal: { seen: [], chats: {} } });
const OWN = checkedMsgOwnData({ notify: { 'signal:maria': { until: 5_000_000_000_000 } }, signalTor: 'always', messengerTorChats: ['12'] });
const NETWORKS = { session: JSON.stringify({ seed: '0123456789abcdef0123456789abcdef', name: 'Ada', chats: [], groups: [] }), signal: '', messenger: JSON.stringify({ c_user: '100012345', xs: 'a' }), at: 5 };
const SIGN_IN = { signIn: 'AAEC', at: 7 };

// Each file of theirs: written with one key, read with another.
const EACH: { name: string; save: (key: StoreKey) => Promise<void>; load: (key: StoreKey) => Promise<unknown>; is: unknown }[] = [
  { name: 'Telegram', save: (key) => saveTelegram(2, key, SIGNED_IN), load: (key) => loadTelegram(2, key), is: SIGNED_IN },
  { name: 'Telegram in hidden chats', save: (key) => saveTelegram(2, key, SIGNED_IN, hiddenHolder(1)), load: (key) => loadTelegram(2, key, hiddenHolder(1)), is: SIGNED_IN },
  { name: "Telegram's sign-in for backups", save: (key) => saveTelegramSignIn(2, key, SIGN_IN), load: (key) => loadTelegramSignIn(2, key), is: SIGN_IN },
  { name: "the chats' notifications and Tor of Messenger, Signal and Session", save: (key) => saveMsgOwn(key, OWN), load: (key) => loadMsgOwn(key), is: OWN },
  { name: 'Session, Signal and Messenger for backups', save: (key) => saveNetworksBackup(key, NETWORKS), load: (key) => loadNetworksBackup(key), is: NETWORKS },
];

test("Telegram's folder and database key made in the core are those of the versions before", { skip }, () => {
  for (const bytes of [new Uint8Array(32).fill(1), randomBytes(32)]) {
    const key = kept(bytes);
    const made = telegramKeys(key);
    assert.deepEqual(made, telegramKeys(bytes));
    // TDLib's own copy is wiped as its space closes: the next one is whole again.
    made.dbKey.fill(0);
    assert.deepEqual(telegramKeys(key), telegramKeys(bytes));
  }
});

test('what the networks keep opens the same whichever way it was written', { skip }, async () => {
  for (const { name, save, load, is } of EACH) {
    files.clear();
    const bytes = randomBytes(32);
    await save(bytes);
    assert.deepEqual(await load(kept(bytes)), is, `${name}: from a version before`);
    await save(kept(bytes));
    assert.deepEqual(await load(bytes), is, `${name}: by a version before`);
    assert.notDeepEqual(await load(kept(randomBytes(32))), is, `${name}: with another key`);
  }
});

test('a key the core let go of is not an account signed out, and nothing is written over it', { skip }, async () => {
  for (const { name, save, load, is } of EACH) {
    files.clear();
    const bytes = randomBytes(32);
    const key = kept(bytes);
    setCurrentSpace(2, key);
    await save(key);
    setCurrentSpace(null);
    keysGo();
    await assert.rejects(load(key), KeyGoneError, name);
    await assert.rejects(save(key), KeyGoneError, name);
    assert.deepEqual(await load(bytes), is, name);
  }
});

test('Telegram opens with the same folder and key after its space closed and its keys went', { skip }, async () => {
  files.clear();
  const opened: { slot: string; key: string }[] = [];
  const closed: string[] = [];
  setTelegramNative({
    available: () => true,
    open: async (slot: string, key: Uint8Array) => void opened.push({ slot, key: toHex(key) }),
    send: async () => JSON.stringify({ '@type': 'ok' }),
    close: async (slot: string) => void closed.push(slot),
    wipe: async () => undefined,
    addListener: () => ({ remove: () => undefined }),
  } as never);
  const bytes = randomBytes(32);
  // Signed in by a version before, which kept the key as bytes.
  await saveTelegram(2, bytes, SIGNED_IN);
  const { slot, dbKey } = telegramKeys(bytes);
  try {
    for (let time = 1; time <= 2; time++) {
      setCurrentSpace(2, kept(bytes));
      runTelegram();
      await settle();
      assert.equal(telegramNow().account, true);
      assert.equal(telegramNow().problem, '');
      assert.deepEqual(opened, Array.from({ length: time }, () => ({ slot, key: toHex(dbKey) })));
      stopTelegram();
      setCurrentSpace(null);
      assert.equal(closed.length, time);
      keysGo();
    }
  } finally {
    stopTelegram();
    setCurrentSpace(null);
    setTelegramNative(null);
  }
});

test("a chat's own notifications are kept with the key of each opening, not with one that went", { skip }, async () => {
  files.clear();
  setMessengerNative({
    available: () => true,
    setInFront: () => undefined,
    open: async () => null,
    close: async () => undefined,
    setCallTexts: () => undefined,
    call: async () => JSON.stringify({ ok: null }),
    addListener: () => ({ remove: () => undefined }),
  } as never);
  const bytes = randomBytes(32);
  const until = 5_000_000_000_000;
  try {
    setCurrentSpace(0, kept(bytes));
    await startMessenger([]);
    await msgSetNotify('signal', 'maria', { until });
    await stopMessenger();
    setCurrentSpace(null);
    keysGo();
    setCurrentSpace(0, kept(bytes));
    await startMessenger([]);
    assert.equal(msgNotifyOf('signal', 'maria')?.until, until);
    await msgSetNotify('session', 'nikos', { until });
    assert.deepEqual(Object.keys((await loadMsgOwn(bytes)).notify).sort(), ['session:nikos', 'signal:maria']);
  } finally {
    await stopMessenger();
    setCurrentSpace(null);
    setMessengerNative(null as never);
  }
});
