// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// What the app does on Sailfish OS so that a closed Erevos says a message came on Matrix, XMPP and
// Nostr (the helper itself: checks/sailfish-watch.check.ts). It gives the helper, through the shell,
// the queues a Matrix or an XMPP server tells of a message in, and the Nostr servers with the public
// key alone (lib/shell-watch.ts, lib/nostr-watch.ts), again as they change and not at every message,
// also after the shell failed to answer; and out of sight its XMPP account lets go of its
// connection, as its server pushes only while no app of the account is on (lib/xmpp-store.ts), and
// takes what came as it shows again, also when the server cannot be reached at first. Nostr servers,
// the XMPP server and the shell are played here; the core is the real one, built to WebAssembly.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { createRequire } from 'node:module';
import { after, before, test } from 'node:test';

import type { Core } from '../lib/core';
import type { MatrixState } from '../lib/matrix';
import type { NostrDmState } from '../lib/nostr-dm';

// The page as Sailfish WebView has it: its shell (sailfish/src/shellserver.cpp), and whether it shows.
process.env.EXPO_PUBLIC_SHELL = 'sailfish';
const page = { visibilityState: 'visible', listeners: new Set<() => void>() };
Object.assign(globalThis, {
  document: {
    get visibilityState() {
      return page.visibilityState;
    },
    addEventListener: (type: string, listener: () => void) => void (type === 'visibilitychange' && page.listeners.add(listener)),
  },
});
const show = (shows: boolean) => {
  page.visibilityState = shows ? 'visible' : 'hidden';
  page.listeners.forEach((listener) => listener());
};

type Given = { words: unknown; waits: { url: string; queues: string[] }[]; nostr?: { key: string; servers: { url: string; kinds: number[] }[] } };
// What the shell was given, in order: null for nothing to wait on.
const given: (Given | null)[] = [];
const said: string[] = [];
let shell: 'answers' | 'fails' | 'silent' = 'answers';
// Another site, as a page may ask it: it may send a plain request, and is not shown the answer; for
// anything else the browser first asks the site whether it may, and the relay's gateway says nothing of that.
const network = globalThis.fetch;
let gateway: 'answers' | 'away' | 'silent' = 'answers';
globalThis.fetch = (async (path: string, init: RequestInit = {}) => {
  if (/^http:\/\/127\.0\.0\.1:/.test(path)) {
    if (init.mode !== 'no-cors' || init.headers || gateway === 'away') throw new TypeError('NetworkError when attempting to fetch resource.');
    if (gateway === 'silent') await new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(new Error('aborted'))));
    await network(path, init);
    return { status: 0, type: 'opaque', ok: false } as Response;
  }
  assert.equal(path, '/__watch');
  if (shell === 'fails') return new Response('no', { status: 500 });
  if (shell === 'silent') await new Promise((resolve) => setTimeout(resolve, 300));
  if (init.method === 'PUT') said.push(String(init.body));
  given.push(init.method === 'PUT' ? (JSON.parse(String(init.body)) as Given) : null);
  return new Response(null, { status: 204 });
}) as typeof fetch;

const { setCore } = await import('../lib/core');
const { followDoor, MATRIX_PUSH_GROUP, XMPP_PUSH_GROUP } = await import('../lib/closed-notices');
const { randomBytes } = await import('../lib/crypto');
const { DEFAULT_INBOX, LOOKUP_RELAYS, FOLLOWS_RELAYS, newNostrDm, wrapMessage } = await import('../lib/nostr-dm');
const { nostrDmForget, nostrDmMake, nostrDmNow, nostrDmSetAccountTor, nostrDmSetClosedNotices, nostrDmSetInbox, runNostrDm, stopNostrDm } = await import('../lib/nostr-dm-store');
const { NostrRelay, setNostrOpen } = await import('../lib/nostr-dm-net');
const { nostrWatchOf } = await import('../lib/nostr-watch');
const { onSight, outOfSightFor } = await import('../lib/out-of-sight');
const { networksOf, startShellWatch, watchListOf } = await import('../lib/shell-watch');
const { runXmpp, setXmppConnect, setXmppLetGo, stopXmpp, xmppAct, xmppNow, xmppSignIn } = await import('../lib/xmpp-store');
const { addXmppContact, sendXmppText } = await import('../lib/xmpp');
const { holdText } = await import('../lib/chat-writing');
const { HS, Homeserver, PASSWORD: MATRIX_PASSWORD } = await import('./matrix-server');
const { setMatrixHttp } = await import('../lib/matrix');
const { keepMatrixPush, setMatrixPushWait, startMatrixPush, stopMatrixPush } = await import('../lib/matrix-push');
const { deleteQueue, fromHex, NO_NEWS, receiveMessage, waitForNews } = await import('../lib/relay');
const { ready: relayReady, relayNote, startRelay } = await import('./real-relay');
const { newSpaceKey, setCurrentSpace } = await import('../lock/keys');
const { EMPTY_SPACE, saveSpaceData } = await import('../lock/space-data');
const { loadXmpp, saveXmpp } = await import('../lock/xmpp-data');
const { FakeRelay } = await import('./nostr-relay');
const { DOMAIN, PASSWORD, person, Server, settle } = await import('./xmpp-server');

const built = new URL('./.core/erevos_ffi.js', import.meta.url);
const core = existsSync(built) ? (createRequire(import.meta.url)(built.pathname) as Record<string, (...args: never[]) => unknown>) : {};
const ready = typeof core.nostrChat === 'function' && typeof core.xmpp === 'function';
relayNote('the check of Matrix’s notices on Sailfish OS');
if (!ready) console.log('Skipping the checks of the app on Sailfish OS: build the core first with node checks/build-core.mjs');

const inbox = new FakeRelay('wss://inbox.alice.example');
const relays = new Map([[inbox.url, inbox], ...[...new Set([...DEFAULT_INBOX, ...LOOKUP_RELAYS, ...FOLLOWS_RELAYS])].map((url) => [url, new FakeRelay(url)] as const)]);

before(() => {
  if (!ready) return;
  setCore(Object.fromEntries(Object.entries(core).map(([name, fn]) => [name, async (...args: never[]) => fn(...args)])) as unknown as Core);
  setNostrOpen(async (url) => {
    const found = relays.get(url);
    if (!found) throw new Error(`No relay at ${url}`);
    return found.link();
  });
});
after(() => {
  setNostrOpen(null);
  setCore(null);
});

async function until(done: () => boolean, what: string, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!done()) {
    if (Date.now() > end) throw new Error(`Waited in vain for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const now = () => given.at(-1);

const account = (change: Partial<NostrDmState> = {}): NostrDmState => ({
  secret: '5e'.repeat(32),
  public: 'ab'.repeat(32),
  inbox: ['wss://one.example', 'wss://two.example/'],
  told: 0,
  chats: {},
  people: {},
  caught: 1,
  seen: [],
  ...change,
});

test('Nostr: the helper is given the public key alone, and each server with what is asked there; an onion address or a key that goes only through Tor, never', () => {
  const watch = nostrWatchOf(account({ oldRelays: ['wss://old.example'] }))!;
  assert.deepEqual(watch.servers.slice(0, 3), [
    { url: 'wss://one.example', kinds: [1059, 4] },
    { url: 'wss://two.example', kinds: [1059, 4] },
    { url: 'wss://old.example', kinds: [4] },
  ]);
  assert.ok(watch.servers.length <= 8);
  assert.equal(watch.key, 'ab'.repeat(32));
  assert.ok(!JSON.stringify(watch).includes('5e5e'));
  const onion = `${'a'.repeat(56)}.onion`;
  assert.ok(!JSON.stringify(nostrWatchOf(account({ inbox: [`ws://${onion}`, `wss://${onion}:443/x`, 'wss://one.example'] }))).includes('onion'));
  assert.equal(nostrWatchOf(null), null);
  assert.equal(nostrWatchOf(account({ closedQuiet: true })), null);
  assert.equal(nostrWatchOf(account({ tor: 'always' })), null);
  // INVISIBLE: the space's own way, whatever the account chose.
  assert.equal(nostrWatchOf(account(), () => true), null);
});

test('a list with only Nostr in it is one, and with Erevos’s own chats off only what other networks need is in it', () => {
  const nostr = nostrWatchOf(account())!;
  const only = JSON.parse(watchListOf({ tor: 'off', queues: [] }, () => null, nostr)!) as Given;
  assert.deepEqual([only.waits, only.nostr], [[], nostr]);
  const url = 'wss://relay.example';
  const door = { tor: 'off' as const, queues: [{ url, token: 'secret', recipientHex: '01'.repeat(24) }], contacts: { url, queues: [{ r: '02'.repeat(24), g: 3 }, { r: '03'.repeat(24), g: MATRIX_PUSH_GROUP }, { r: '04'.repeat(24), g: XMPP_PUSH_GROUP }] } };
  assert.deepEqual((JSON.parse(watchListOf(networksOf(door), () => null)!) as Given).waits.flatMap((w) => w.queues), ['03'.repeat(24), '04'.repeat(24)]);
  assert.equal(watchListOf(networksOf({ ...door, contacts: undefined }), () => null), null);
});

test('the shell is given it all, again as the Nostr servers, the choice or the XMPP notices change, not at a message; after an answer that failed too, and nothing is left once the space closes', { skip: !ready }, async () => {
  const key = newSpaceKey();
  const own = '11'.repeat(24);
  await saveSpaceData(3, key, { ...EMPTY_SPACE, url: 'wss://relay.example', tor: 'off', ownQueue: { recipientHex: own, senderHex: '12'.repeat(24) } });
  setCurrentSpace(3, key);
  const stop = startShellWatch();
  try {
    await until(() => !!now(), 'the first list');
    assert.deepEqual([now()!.waits.map((w) => w.queues), now()!.nostr], [[[own]], undefined]);
    runNostrDm();
    await until(() => nostrDmNow().loaded, 'the account to load');
    await nostrDmMake();
    await nostrDmSetInbox([inbox.url]);
    const alice = nostrDmNow().state!;
    await until(() => now()?.nostr?.servers.some((s) => s.url === inbox.url && s.kinds.includes(1059)) ?? false, 'the Nostr servers');
    assert.equal(now()!.nostr!.key, alice.public);
    assert.ok(now()!.nostr!.servers.length <= 8);
    assert.ok(!said.join('').includes(alice.secret));

    // A message comes: nothing to say to the helper.
    const before = given.length;
    const bob = await newNostrDm();
    const { wraps } = await wrapMessage(bob, alice.public, 14, [], 'γεια');
    const relay = await NostrRelay.open(inbox.url, null);
    assert.equal((await relay.publish(wraps[alice.public])).ok, true);
    relay.close();
    await until(() => nostrDmNow().state?.chats[bob.public]?.messages.length === 1, 'the message');
    await pause(100);
    assert.equal(given.length, before);

    // Turned off, and on again; the shell fails to answer in between: the next change is given whole.
    shell = 'fails';
    await nostrDmSetClosedNotices(false);
    await pause(50);
    assert.equal(given.length, before);
    shell = 'silent';
    // Two changes at once: in order, the last one is what stays.
    await Promise.all([nostrDmSetClosedNotices(true), nostrDmSetClosedNotices(false)]);
    await until(() => given.length > before && now()?.nostr === undefined, 'no Nostr, as it was turned off last');
    shell = 'answers';
    await nostrDmSetClosedNotices(true);
    await until(() => !!now()?.nostr, 'the Nostr servers again');
    await nostrDmSetAccountTor('always');
    await until(() => now()?.nostr === undefined, 'nothing for a key that goes only through Tor');
    await nostrDmSetAccountTor('never');
    await until(() => !!now()?.nostr, 'the Nostr servers once more');

    // The XMPP server is asked to push to a queue of its own: the helper waits on it at once, with no word from the door.
    const pushed = '13'.repeat(24);
    const server = new Server();
    const ann = await person(server, 'ann');
    ann.connection.close();
    await saveXmpp(3, key, { ...ann.state, push: { url: 'wss://relay.example', recipientHex: pushed, senderHex: '14'.repeat(24), jid: 'relay.example' } });
    await followDoor(3, key);
    await until(() => now()?.waits.some((w) => w.queues.includes(pushed)) ?? false, 'the queue of the XMPP notices');
    assert.ok(now()!.nostr);
    await saveXmpp(3, key, null);
    await followDoor(3, key);
    await until(() => !now()?.waits.some((w) => w.queues.includes(pushed)), 'the queue gone with the account');

    await nostrDmForget();
    await until(() => now()?.nostr === undefined, 'no Nostr once its key is forgotten');
  } finally {
    stop();
    await until(() => now() === null, 'nothing left with the helper');
    stopNostrDm();
    setCurrentSpace(null);
  }
});

test('before the Nostr account loads, and with Erevos’s own chats off or no server at all, the helper has its servers', { skip: !ready }, async () => {
  const key = newSpaceKey();
  const { saveNostrDm } = await import('../lock/nostr-dm-data');
  const alice = { ...(await newNostrDm()), inbox: [inbox.url] };
  await saveNostrDm(4, key, alice);
  await saveSpaceData(4, key, { ...EMPTY_SPACE, tor: 'off' });
  setCurrentSpace(4, key);
  for (const erevos of [true, false]) {
    const count = given.length;
    const stop = startShellWatch(erevos);
    await until(() => given.length > count, 'a list');
    assert.equal(now()?.nostr?.key, alice.public);
    assert.deepEqual(now()?.waits, []);
    stop();
    await until(() => now() === null, 'nothing left with the helper');
  }
  setCurrentSpace(null);
});

test('out of sight is known only once the page hides, twice at once as once, and showing again is told once', () => {
  let shown = 0;
  const stop = onSight(() => shown++);
  assert.equal(outOfSightFor(), 0);
  show(false);
  show(false);
  assert.ok(outOfSightFor(Date.now() + 5000) >= 5000);
  show(true);
  show(true);
  assert.deepEqual([outOfSightFor(), shown], [0, 1]);
  stop();
  show(false);
  show(true);
  assert.equal(shown, 1);
});

test('XMPP: out of sight, with its notices on, the account lets go of its connection, connects for a message set to go then, and takes what came as Erevos shows, though the server fails at first', { skip: !ready }, async () => {
  const key = randomBytes(32);
  const server = new Server();
  const ann = await person(server, 'ann');
  const ben = `ben@${DOMAIN}`;
  const on = () => [...server.bound.keys()].filter((full) => full.startsWith(ben)).length;
  let refused = 0;
  let refuse = false;
  setXmppConnect(async () => {
    if (!refuse) return server.connect();
    refused++;
    throw new Error('unreachable');
  });
  setXmppLetGo(400, 20);
  setCurrentSpace(5, key);
  try {
    runXmpp();
    await until(() => xmppNow().loaded, 'the account to load');
    await xmppSignIn(ben, PASSWORD);
    await until(() => xmppNow().online && !!xmppNow().state?.omemo2?.live, 'the account online');
    await addXmppContact(ann.state, ann.connection, ben, 'Ben');
    await settle([ann]);

    // Its notices off: it stays connected, as it would tell of nothing otherwise.
    show(false);
    await pause(600);
    assert.equal(on(), 1);
    show(true);

    await xmppAct(async (state) => void (state.push = { url: 'wss://relay.example', recipientHex: '13'.repeat(24), senderHex: '14'.repeat(24), jid: 'relay.example' }));
    // A look elsewhere for a moment ends nothing.
    show(false);
    await pause(20);
    show(true);
    await pause(500);
    assert.equal(on(), 1);

    show(false);
    await until(() => on() === 0, 'the connection let go of');
    assert.equal(xmppNow().online, false);
    assert.equal(xmppNow().problem, '');
    await pause(150);
    assert.equal(on(), 0);
    await sendXmppText(ann.state, ann.connection, ben, 'όσο έλειπες');

    // A message set to go later, its time now: connected for it, and let go of again once it is gone.
    await xmppAct(async (state) => void (state.writing = holdText(state.writing, { chat: `ann@${DOMAIN}`, text: 'later', at: Date.now() })!.writing));
    await until(() => on() === 1 && xmppNow().online, 'connected for the message set to go');
    await xmppAct(async (state) => void (state.writing = {}));
    await until(() => on() === 0, 'the connection let go of again');

    // More comes, and Erevos shows while the server cannot be reached: it goes on trying.
    await sendXmppText(ann.state, ann.connection, ben, 'και μετά');
    refuse = true;
    show(true);
    await until(() => refused === 1, 'a try');
    refuse = false;
    // Hidden and shown again: the try waiting to be made is made at once.
    show(false);
    show(true);
    await until(() => on() === 1, 'connected as Erevos shows', 1900);
    await until(() => (xmppNow().state?.chats[`ann@${DOMAIN}`]?.messages.length ?? 0) >= 2, 'what came meanwhile');
    assert.deepEqual(xmppNow().state!.chats[`ann@${DOMAIN}`].messages.map((m) => m.text), ['όσο έλειπες', 'και μετά']);
    assert.equal(xmppNow().problem, '');

    // The space closes out of sight, let go of or not: nothing connects any more.
    show(false);
    await until(() => on() === 0, 'let go of');
    stopXmpp();
    show(true);
    await pause(150);
    assert.equal(on(), 0);
    assert.equal((await loadXmpp(5, key))?.chats[`ann@${DOMAIN}`].messages.length, 2);
  } finally {
    show(true);
    stopXmpp();
    setXmppLetGo();
    setXmppConnect(undefined);
    setCurrentSpace(null);
    ann.connection.close();
  }
});

test('Matrix: the relay is seen to take the pushes by its own queue, as the page is not shown what its gateway answers; one that takes none, is away or silent leaves nothing behind', { skip: !relayReady }, async () => {
  const url = await startRelay();
  const server = new Homeserver();
  setMatrixHttp(async (request) => server.answer(request));
  const login = server.answer({ method: 'POST', url: `${HS}/_matrix/client/v3/login`, body: { identifier: { user: 'ann' }, password: MATRIX_PASSWORD } }).json;
  const state = { homeserver: HS, userId: login.user_id, deviceId: login.device_id, accessToken: login.access_token } as MatrixState;
  const pushers = () => (server.pushers.get(state.userId) ?? []).map((p) => p.pushkey);
  const count = async (push: { recipientHex: string }) => (await waitForNews({ url }, fromHex(push.recipientHex), 0, NO_NEWS))!.messages;
  try {
    const push = await startMatrixPush(state, { url });
    assert.deepEqual(pushers(), [push.senderHex]);
    const before = await count(push);
    // The homeserver, no page, is shown the answer.
    const asPage = globalThis.fetch;
    globalThis.fetch = network;
    await server.push(state.userId, '$one').finally(() => (globalThis.fetch = asPage));
    assert.equal(await count(push), before + 1);
    // Looked at again at the next start, twice at once too: as it is, with nothing told of that never came.
    assert.deepEqual(await Promise.all([keepMatrixPush(state, push, { url }), keepMatrixPush(state, push, { url })]), [push, push]);
    assert.equal(await count(push), before + 1);
    server.pushers.set(state.userId, []);
    assert.equal(await keepMatrixPush(state, push, { url }), push);
    assert.deepEqual(pushers(), [push.senderHex]);
    // The relay lost the queue: a new one, and its pusher in place of the old.
    await deleteQueue({ url }, fromHex(push.recipientHex));
    const next = await keepMatrixPush(state, push, { url });
    assert.notEqual(next.senderHex, push.senderHex);
    assert.deepEqual(pushers(), [next.senderHex]);
    await stopMatrixPush(state, next, { url });
    assert.deepEqual(pushers(), []);
    await assert.rejects(receiveMessage({ url }, fromHex(next.recipientHex)));

    // Its gateway away, or silent, or a relay that takes no pushes: refused, in time.
    setMatrixPushWait(200);
    for (const way of ['away', 'silent'] as const) {
      gateway = way;
      await assert.rejects(startMatrixPush(state, { url }), /does not take Matrix notices/);
    }
    gateway = 'answers';
    await assert.rejects(startMatrixPush(state, { url: await startRelay(false, '', false, { EREVOS_RELAY_MATRIX_PUSH: 'off' }) }), /does not take Matrix notices/);
    assert.deepEqual(pushers(), []);
  } finally {
    gateway = 'answers';
    setMatrixPushWait();
  }
});
