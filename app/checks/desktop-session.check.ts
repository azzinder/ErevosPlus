// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Session in Erevos+ on a computer (desktop/session/): its messages written and read field by field
// as Session's apps write them; the 13 words both ways; keys and ids as the phone makes them, never
// rounded; the onion layers as a service node opens them; its state kept encrypted and opened again;
// the messages it takes as the phone takes them; and no calls. With Session's own library
// (SESSION_LIB, as messenger/session-desktop/build.sh builds it) also an account made and brought back.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { createHash, createCipheriv, createHmac, diffieHellman, createPrivateKey, createPublicKey, generateKeyPairSync, randomBytes } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

const require = createRequire(import.meta.url);
type Obj = Record<string, unknown>;
const protos = require('../../desktop/session/protos.js') as { ENUMS: Record<string, number>; encode(name: string, o: Obj): Buffer; decode(name: string, b: Buffer): Obj };
const mnemonic = require('../../desktop/session/mnemonic.js') as { encode(seed: Buffer): string; decode(words: string): Buffer | null };
const net = require('../../desktop/session/net.js') as {
  SessionNet: new (lib: unknown, note?: (s: string) => void) => {
    layer(plain: Buffer, xHex: string): { ciphertext: Buffer; key: Buffer; ephemeral: string };
    frame(c: Buffer, json: Obj): Buffer;
    setProxy(url: string, required: boolean): void;
    post(url: string, body: Buffer, seed: boolean): Promise<Buffer>;
  };
  bencodedReply(d: Buffer): { code: number; body: Buffer };
};
type Engine = {
  init(dir: string, key: string): void;
  call: { async(op: string, args: string, done: (e: unknown, t: string) => void): void };
  next: { async(ms: number, done: (e: unknown, t: string) => void): void };
  [k: string]: unknown;
};
const eng = require('../../desktop/session/engine.js') as {
  SessionEngine: new (library: string) => Engine;
  readArgs(text: string): Obj;
  toJson(v: unknown): string;
  keyArg(v: unknown): bigint;
  legacyDecrypt(data: Buffer, key: Buffer, digest: Buffer | null, size: number): Buffer;
};
const { numbered } = require('../../desktop/engines.js') as { numbered: (args: string, service?: string, op?: string) => string };

const read = (file: string) => readFileSync(join(import.meta.dirname, '../..', file), 'utf8');

test('Session’s messages are written field by field as its apps write them, and read back', () => {
  const att = { id: 0, contentType: 'image/jpeg', key: Buffer.alloc(32, 1), size: 1234, fileName: 'a.jpg', url: 'http://filev2.getsession.org/file/7#d', width: 640, height: 480 };
  const content = {
    dataMessage: { body: 'γεια', timestamp: 1_796_000_000_123, attachments: [att], quote: { id: 1_796_000_000_000, author: `05${'ab'.repeat(32)}`, text: 'q' }, profile: { displayName: 'Νεκ' } },
    expirationType: protos.ENUMS.DELETE_AFTER_SEND,
    expirationTimer: 3600,
    sigTimestamp: 1_796_000_000_123,
  };
  const bytes = protos.encode('Content', content);
  // The fields in their numbers' order: dataMessage (1, length-delimited) first, sigTimestamp (15) last.
  assert.equal(bytes[0], (1 << 3) | 2);
  const back = protos.decode('Content', bytes) as typeof content;
  assert.equal(back.dataMessage.body, 'γεια');
  assert.equal(back.dataMessage.timestamp, 1_796_000_000_123);
  assert.deepEqual(Buffer.from((back.dataMessage.attachments[0] as { key: Buffer }).key), att.key);
  assert.equal(back.dataMessage.attachments[0].id, 0, 'fixed64 id kept, as the phone sets it');
  assert.equal(back.dataMessage.quote.author, content.dataMessage.quote.author);
  assert.equal(back.expirationTimer, 3600);
  assert.equal(back.sigTimestamp, content.sigTimestamp);
  // A field left out is not there (the phone's hasX()), one not known is passed over.
  assert.ok(!('callMessage' in back));
  const unknown = Buffer.concat([Buffer.from([(99 << 3) | 0, 0x05]).subarray(0, 0), Buffer.from([0x98, 0x06, 0x05]), bytes]);
  assert.equal((protos.decode('Content', unknown) as typeof content).dataMessage.body, 'γεια');
  // Repeated numbers packed, as protobuf may write them.
  const packed = Buffer.from([(3 << 3) | 2, 3, 1, 2, 3]);
  assert.deepEqual(protos.decode('CallMessage', packed).sdpMLineIndexes, [1, 2, 3]);
  // Cut short: refused, never half read.
  assert.throws(() => protos.decode('Content', bytes.subarray(0, bytes.length - 3)), /cut short/);
  // An empty message (a member left) is still the field.
  const left = protos.decode('GroupUpdateMessage', protos.encode('GroupUpdateMessage', { memberLeftMessage: {} }));
  assert.ok('memberLeftMessage' in left);
});

test('the 13 words carry the seed both ways, as Session’s apps read them', () => {
  for (let i = 0; i < 50; i++) {
    const seed = randomBytes(16);
    const words = mnemonic.encode(seed);
    assert.equal(words.split(' ').length, 13);
    assert.deepEqual(mnemonic.decode(words), seed);
    // Capitals, commas and only the first three letters are enough, as on the phone.
    assert.deepEqual(mnemonic.decode(words.toUpperCase().split(' ').map((w) => w.slice(0, 3)).join(', ')), seed);
  }
  const words = mnemonic.encode(Buffer.alloc(16, 0x2a)).split(' ');
  assert.equal(mnemonic.decode(words.slice(0, 12).join(' ')), null);
  const other = words[12] === 'abbey' ? 'ability' : 'abbey';
  assert.equal(mnemonic.decode([...words.slice(0, 12), other].join(' ')), null, 'a wrong checksum word');
  assert.equal(mnemonic.decode([...words.slice(0, 11), 'zzzz', words[12]].join(' ')), null);
  // The list is Session's, of 1626 words.
  assert.equal(read('desktop/session/english.txt').trim().split(',').length, 1626);
});

test('keys are the phone’s, below -2^62, and go both ways whole', () => {
  const e = new eng.SessionEngine('none') as Engine & { keyOf(id: string): bigint; idOf(k: unknown): string | undefined; pollKey(id: string): bigint; isKey(k: bigint): boolean };
  const id = `05${'ab'.repeat(32)}`;
  // Session.kt keyOf: Long.MIN_VALUE + (first 8 bytes of SHA-256 & (2^62 - 1)).
  const d = createHash('sha256').update(`erevos-session:${id}`).digest().readBigUInt64BE(0);
  const k = e.keyOf(id);
  assert.equal(k, -(1n << 63n) + (d & ((1n << 62n) - 1n)));
  assert.equal(k, -4792912670235261412n);
  assert.ok(e.isKey(k) && k < -(1n << 62n));
  // As the shell gives it (numbered), the key read back whole, as text or as a number.
  const args = eng.readArgs(numbered(JSON.stringify({ thread: k.toString(), to: [k.toString()], text: '123456789012345678' }), 'session', 'sendText'));
  assert.equal(eng.keyArg(args.thread), k);
  assert.equal(e.idOf(args.thread), id);
  assert.equal(args.text, '123456789012345678');
  assert.equal(eng.toJson({ thread: k, n: 1, s: 'x' }), `{"thread":${k},"n":1,"s":"x"}`);
  const poll = e.pollKey('ss:1:05x');
  assert.ok(poll >= 0n && poll < 1n << 63n);
});

test('onion layers open as a service node opens them; answers from a server read', () => {
  // The library's X25519, as Node has it.
  const raw = (key: { export(o: Obj): Buffer }, type: 'spki' | 'pkcs8') => (key.export({ format: 'der', type }) as Buffer).subarray(type === 'spki' ? 12 : 16);
  const lib = {
    call(op: string, a: Obj = {}) {
      if (op === 'xPair') {
        const { publicKey, privateKey } = generateKeyPairSync('x25519');
        return { public: raw(publicKey as never, 'spki').toString('hex'), secret: raw(privateKey as never, 'pkcs8').toString('hex') };
      }
      if (op === 'ecdh') {
        const pub = createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b656e032100', 'hex'), Buffer.from(String(a.pk), 'hex')]), format: 'der', type: 'spki' });
        const priv = createPrivateKey({ key: Buffer.concat([Buffer.from('302e020100300506032b656e04220420', 'hex'), Buffer.from(String(a.sk), 'hex')]), format: 'der', type: 'pkcs8' });
        return diffieHellman({ publicKey: pub, privateKey: priv }).toString('hex');
      }
      throw new Error(op);
    },
  };
  const n = new net.SessionNet(lib);
  const node = generateKeyPairSync('x25519');
  const nodeX = raw(node.publicKey as never, 'spki').toString('hex');
  const plain = Buffer.from('{"method":"info"}');
  const l = n.layer(plain, nodeX);
  // The node: ECDH with the layer's own key, HMAC-SHA256 keyed "LOKI", AES-256-GCM iv ‖ ciphertext ‖ tag.
  const shared = diffieHellman({ publicKey: createPublicKey({ key: Buffer.concat([Buffer.from('302a300506032b656e032100', 'hex'), Buffer.from(l.ephemeral, 'hex')]), format: 'der', type: 'spki' }), privateKey: node.privateKey });
  const key = createHmac('sha256', 'LOKI').update(shared).digest();
  assert.deepEqual(key, l.key);
  const c = l.ciphertext;
  const dec = require('node:crypto').createDecipheriv('aes-256-gcm', key, c.subarray(0, 12));
  dec.setAuthTag(c.subarray(c.length - 16));
  assert.deepEqual(Buffer.concat([dec.update(c.subarray(12, c.length - 16)), dec.final()]), plain);
  // The frame: 4 bytes little-endian length, the ciphertext, the JSON.
  const f = n.frame(Buffer.from('abc'), { headers: '' });
  assert.equal(f.readUInt32LE(0), 3);
  assert.equal(f.subarray(7).toString(), '{"headers":""}');
  // A server's answer, bencoded.
  const r = net.bencodedReply(Buffer.from('l12:{"code":201}5:helloe'));
  assert.equal(r.code, 201);
  assert.equal(r.body.toString(), 'hello');
  assert.throws(() => net.bencodedReply(Buffer.from('l99:{}e')));
});

test('a computer has no Tor for Session: it never goes straight where it must not, and has no calls', async () => {
  const n = new net.SessionNet({ call: () => ({}) });
  assert.throws(() => n.setProxy('socks5h://127.0.0.1:9050', true), /not on a computer/);
  await assert.rejects(n.post('https://example.invalid/', Buffer.alloc(0), false), /Session waits/);
  n.setProxy('', true);
  await assert.rejects(n.post('https://example.invalid/', Buffer.alloc(0), false), /Session waits/);
  // No calls: none sent, none taken, no buttons.
  const engine = read('desktop/session/engine.js');
  assert.match(engine, /case 'callSend':\s*throw new Error\('Session calls are not on a computer'\);/);
  assert.doesNotMatch(engine, /sessionCall/);
  assert.match(read('app/modules/erevos-messenger/index.web.ts'), /export const SESSION_CALLS = false;/);
  assert.match(read('app/components/session-more.tsx'), /if \(!SESSION_CALLS\) return null;/);
});

/** An engine over a library of the checks' own: keys made from the seed's hash, as the real one makes them from the seed. */
function fakeSession() {
  const dir = mkdtempSync(join(tmpdir(), 'erevos-session-'));
  const e = new eng.SessionEngine('none') as Engine & Record<string, (...a: never[]) => unknown> & { lib: unknown; available: boolean; dir: string; key: Buffer; net: unknown };
  e.dir = dir;
  e.key = randomBytes(32);
  e.lib = {
    call(op: string, a: Obj = {}) {
      if (op === 'keys') {
        const h = createHash('sha256').update(String(a.seed)).digest('hex');
        return { edSecret: h + h, edPublic: h, xPublic: createHash('sha256').update(h).digest('hex') };
      }
      if (op === 'groupCloseAll') return true;
      throw new Error(`not in the checks: ${op}`);
    },
  };
  e.net = { now: () => 1_796_000_000_000 };
  e.available = true;
  const events: Obj[] = [];
  e.emit = ((o: Obj) => events.push(JSON.parse(eng.toJson(o)) as Obj)) as never;
  const call = (op: string, a: Obj = {}) => new Promise<Obj>((resolve) => e.call.async(op, JSON.stringify(a), (_err, t) => resolve(JSON.parse(t) as Obj)));
  return { dir, e, events, call };
}

test('a Session name is believed only when three different nodes give the same ID', async () => {
  const good = `05${'a'.repeat(64)}`;
  const bad = `05${'b'.repeat(64)}`;
  const nodes = ['n1', 'n2', 'n3', 'n4', 'n5'].map((ed) => ({ ip: ed, port: 1, ed }));
  /** What the name comes to when each node answers with `says`, and which nodes were asked. */
  const ask = async (says: (node: string, nth: number) => string | null, known = nodes) => {
    const { dir, e } = fakeSession();
    const asked: string[] = [];
    try {
      e.lib = { call: (op: string, a: Obj = {}) => (op === 'hash32' ? 'hash' : op === 'ons' ? a.cipher : null) };
      const ways = new net.SessionNet(e.lib) as unknown as Obj;
      ways.nodes = async () => known;
      ways.rpc = async (node: { ed: string }) => {
        asked.push(node.ed);
        const id = says(node.ed, asked.length);
        if (id === 'fails') throw new Error('no answer');
        return { result: id ? { encrypted_value: id, nonce: 'n' } : {} };
      };
      e.net = ways;
      const id = await (e as unknown as { ons(name: string): Promise<string | null> }).ons('someone');
      return { id, asked };
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  };
  const all = await ask(() => good);
  assert.equal(all.id, good);
  assert.equal(new Set(all.asked).size, 3, 'three different nodes');
  for (const nth of [1, 2, 3]) {
    assert.equal((await ask((_n, k) => (k === nth ? bad : good))).id, null, 'one node with an ID of its own');
    assert.equal((await ask((_n, k) => (k === nth ? null : good))).id, null, 'one node that knows no such name');
    assert.equal((await ask((_n, k) => (k === nth ? 'fails' : good))).id, null, 'one node that does not answer');
  }
  assert.equal((await ask(() => null)).id, null);
  const few = await ask(() => good, nodes.slice(0, 2));
  assert.deepEqual(few, { id: null, asked: [] }, 'fewer than three nodes known: nothing is asked');
});

test('the state is kept encrypted with the shell’s key, opened again whole, and never over another account', async () => {
  const { dir, e, call } = fakeSession();
  const made = (await call('create', { name: ' Νεκ ' })) as { ok: { id: string; words: string } };
  assert.match(made.ok.id, /^05[0-9a-f]{64}$/);
  assert.deepEqual(await call('create', {}), { error: 'there is already a Session account here' });
  const id = `05${'cd'.repeat(32)}`;
  await call('startChat', { id, name: 'Άννα' });
  const kept = readFileSync(join(dir, 'state.bin'));
  assert.ok(!kept.includes(Buffer.from(id)) && !kept.includes(Buffer.from('Άννα')), 'encrypted');
  const backup = (await call('backupState')) as { ok: string };
  assert.ok(JSON.parse(backup.ok).chats.some((c: { id: string }) => c.id === id));
  // Opened again with the same key: the same account and chat; with another key, an error, never "no account".
  const again = fakeSession();
  again.e.dir = dir;
  again.e.key = e.key;
  assert.deepEqual(await again.call('open'), { ok: { registered: true } });
  assert.equal(((await again.call('sessionId')) as { ok: string }).ok, made.ok.id);
  const wrong = fakeSession();
  wrong.e.dir = dir;
  assert.match(String(((await wrong.call('open')) as { error: string }).error), /δεν ανοίγει/);
  // A backup of another account is never put over this one.
  const other = JSON.stringify({ ...JSON.parse(backup.ok), seed: '11'.repeat(16) });
  assert.deepEqual(await again.call('restoreState', { state: other }), { error: 'other-account' });
  assert.deepEqual(await again.call('restoreState', { state: backup.ok }), { ok: true });
  assert.deepEqual(await again.call('open'), { ok: { registered: true } });
  // Signing out takes the account and its media, never the shell's sealed key beside them.
  require('node:fs').writeFileSync(join(dir, 'store.key'), 'sealed');
  assert.deepEqual(await again.call('logout'), { ok: true });
  assert.deepEqual(readdirSync(dir), ['store.key']);
  rmSync(dir, { recursive: true, force: true });
  rmSync(wrong.dir, { recursive: true, force: true });
  rmSync(again.dir, { recursive: true, force: true });
});

test('messages are taken as the phone takes them: text, replies, reactions and votes, unsends, timers, read receipts', async () => {
  const { dir, e, events, call } = fakeSession();
  await call('create', { name: 'Me' });
  const me = ((await call('sessionId')) as { ok: string }).ok;
  const them = `05${'ef'.repeat(32)}`;
  const handle = e.handle.bind(e) as (c: Obj, sender: string, ts: number, group: string | null, hash: string) => void;
  handle({ dataMessage: { body: 'γεια', timestamp: 1, profile: { displayName: 'Άννα' } } }, them, 1000, null, 'h1');
  const thread = events.find((x) => x.type === 'thread') as { thread: { name: string; unread: boolean; network: string } };
  assert.equal(thread.thread.network, 'session');
  const msg = events.filter((x) => x.type === 'message').pop() as { message: { id: string; text: string; mine: boolean } };
  assert.deepEqual([msg.message.id, msg.message.text, msg.message.mine], [`ss:1000:${them}`, 'γεια', false]);
  assert.equal((events.filter((x) => x.type === 'thread').pop() as typeof thread).thread.name, 'Άννα');
  // A poll, as Session's apps read it, and a vote as a reaction with its number.
  handle({ dataMessage: { body: '📊 Πού;\n1️⃣ Εδώ\n2️⃣ Εκεί\n↳ Ψήφισε με αντίδραση: 1️⃣ 2️⃣' } }, them, 2000, null, 'h2');
  assert.ok(events.some((x) => x.type === 'poll' && (x.options as unknown[]).length === 2));
  handle({ dataMessage: { reaction: { id: 2000, author: them, emoji: '2️⃣', action: protos.ENUMS.REACT } } }, them, 2100, null, 'h3');
  const state = events.filter((x) => x.type === 'pollState').pop() as { votes: Record<string, number[]> };
  assert.deepEqual(Object.values(state.votes), [[2]]);
  // A timer set by them: said, and the chat follows it.
  handle({ dataMessage: { flags: protos.ENUMS.EXPIRATION_TIMER_UPDATE }, expirationType: 2, expirationTimer: 3600 }, them, 3000, null, 'h4');
  assert.equal((events.filter((x) => x.type === 'message').pop() as typeof msg).message.text, '⏱ Τα μηνύματα εξαφανίζονται μετά από 1 ώρα');
  // Unsent by them: gone, its files with it and no other's, and not taken again when the swarm hands it out again.
  const media = join(dir, 'media');
  mkdirSync(media, { recursive: true });
  for (const name of [`ss_1000_${them}_0.jpg`, `ss_1000_${them}_1`, `ss_2000_${them}_0.jpg`]) writeFileSync(join(media, name), 'kept');
  handle({ unsendRequest: { timestamp: 1000, author: them } }, them, 3100, null, 'h5');
  assert.ok(events.some((x) => x.type === 'deleted' && x.id === `ss:1000:${them}`));
  assert.deepEqual(readdirSync(media), [`ss_2000_${them}_0.jpg`]);
  const before = events.length;
  handle({ dataMessage: { body: 'γεια' } }, them, 1000, null, 'h1');
  assert.equal(events.length, before);
  // Unsent by someone else: nothing.
  handle({ unsendRequest: { timestamp: 2000, author: me } }, them, 3200, null, 'h6');
  assert.ok(!events.some((x) => x.type === 'deleted' && x.id === `ss:2000:${them}`));
  // A call: not taken on a computer.
  handle({ callMessage: { type: protos.ENUMS.PRE_OFFER, uuid: 'x' } }, them, 3300, null, 'h7');
  assert.ok(!events.some((x) => x.type === 'sessionCall'));
  // Our own message from another device goes to its chat (syncTarget), without one nowhere.
  handle({ dataMessage: { body: 'από αλλού', syncTarget: them } }, me, 4000, null, 'h8');
  assert.equal((events.filter((x) => x.type === 'message').pop() as typeof msg).message.mine, true);
  // Their read receipt (#110): ours in the chat with them becomes read; a time not ours, or from
  // someone else, does nothing. The receipt's bytes read as Session's apps write them.
  const receipt = protos.decode('Content', protos.encode('Content', { receiptMessage: { type: 1, timestamp: [4000, 1000, 999] } }));
  handle(receipt, them, 4100, null, 'h9');
  const marked = events.filter((x) => x.type === 'receipt');
  assert.deepEqual(marked, [{ type: 'receipt', ids: [`ss:4000:${me}`], mark: 'read' }]);
  handle(receipt, `05${'cd'.repeat(32)}`, 4200, null, 'h10');
  handle(receipt, them, 4300, null, 'h11');
  assert.equal(events.filter((x) => x.type === 'receipt').length, 1);
  rmSync(dir, { recursive: true, force: true });
});

test('a file that comes after its message was taken back is not kept', async () => {
  const { dir, e, events, call } = fakeSession();
  await call('create', { name: 'Me' });
  const them = `05${'ef'.repeat(32)}`;
  const handle = e.handle.bind(e) as (c: Obj, sender: string, ts: number, group: string | null, hash: string) => void;
  const lib = e.lib as Obj;
  lib.callAsync = async () => Buffer.from('a picture').toString('base64');
  let come: (r: Obj) => void = () => {};
  (e.net as Obj).server = () => new Promise<Obj>((done) => (come = done));
  const picture = { contentType: 'image/jpeg', url: `http://files.example/file/7#p=${'a'.repeat(64)}&d`, key: Buffer.alloc(32) };
  const settled = () => new Promise<void>((done) => setTimeout(done, 20));
  // It comes while the message is there: kept.
  handle({ dataMessage: { body: '', attachments: [picture] } }, them, 1000, null, 'm1');
  come({ code: 200, body: Buffer.from('sealed') });
  await settled();
  assert.deepEqual(readdirSync(join(dir, 'media')), [`ss_1000_${them}_0.jpg`]);
  // It comes after the message was taken back: not kept.
  handle({ dataMessage: { body: '', attachments: [picture] } }, them, 2000, null, 'm2');
  handle({ unsendRequest: { timestamp: 2000, author: them } }, them, 2100, null, 'm3');
  come({ code: 200, body: Buffer.from('sealed') });
  await settled();
  assert.ok(events.some((x) => x.type === 'deleted' && x.id === `ss:2000:${them}`));
  assert.deepEqual(readdirSync(join(dir, 'media')), [`ss_1000_${them}_0.jpg`]);
  rmSync(dir, { recursive: true, force: true });
});

test('the older attachments open as the phone opens them (AES-CBC, HMAC-SHA256, padding cut)', () => {
  const key = randomBytes(64);
  const plain = Buffer.from('a picture, as it was');
  const iv = randomBytes(16);
  const c = createCipheriv('aes-256-cbc', key.subarray(0, 32), iv);
  const body = Buffer.concat([iv, c.update(Buffer.concat([plain, Buffer.alloc(11)])), c.final()]);
  const data = Buffer.concat([body, createHmac('sha256', key.subarray(32)).update(body).digest()]);
  const digest = createHash('sha256').update(data).digest();
  assert.deepEqual(eng.legacyDecrypt(data, key, digest, plain.length), plain);
  const bad = Buffer.from(data);
  bad[20] ^= 1;
  assert.throws(() => eng.legacyDecrypt(bad, key, null, plain.length), /mac/);
  assert.throws(() => eng.legacyDecrypt(data, key, Buffer.alloc(32), plain.length), /digest/);
});

test('the shell shows Session’s media opened by its key, builds Session where the others are, and the app shows Session on a computer', () => {
  const engines = read('desktop/engines.js');
  assert.match(engines, /\['session', 'media'\]/);
  assert.match(engines, /where\(process\.env\.SESSION_LIB, 'erevos_session'\)/);
  assert.match(engines, /if \(prefix === 'erevos_session'\) \{/);
  // Session keeps its media sealed with its own key, as the shell opens it (sealed.js).
  const engine = read('desktop/session/engine.js');
  assert.match(engine, /fs\.writeFileSync\(tmp, sealFile\(this\.key, plain\)/);
  assert.doesNotMatch(engine, /writeFileSync\([^,]+, (?:plain|bytes)\b/);
  assert.match(read('desktop/set-edition.mjs'), /build\.files\.push\('session\/\*\.js', 'session\/english\.txt', 'session\/seed\*\.pem'\);/);
  const ci = read('.github/workflows/erevosgram.yml');
  assert.match(ci, /EXPO_PUBLIC_ENGINES: signal,messenger,session/);
  assert.match(ci, /engines=signal\+messenger\+session/);
  assert.match(ci, /messenger\/session-desktop\/build\.sh \$\{\{ matrix\.system \}\} desktop\/engines/);
  // Every answer of the library is written even with a name that is not UTF-8 (a group's admin sets it), so a group
  // is never left unread because of its name.
  const shim = read('messenger/session-desktop/shim.cpp');
  assert.equal((shim.match(/\.dump\(-1, ' ', false, json::error_handler_t::replace\)/g) ?? []).length, 2);
  assert.doesNotMatch(shim, /\}\}\.dump\(\)\)/);
  // The library is libsession-util at the commit the phone's pins.
  assert.match(read('messenger/session-desktop/build.sh'), /COMMIT=1d565e3161b6532536f24876b4817d0fc579a279/);
  assert.match(read('app/modules/erevos-messenger/index.web.ts'), /s === 'signal' \|\| s === 'messenger' \|\| s === 'session'/);
  // The seed nodes are trusted only with their own certificates, which are the phone's.
  for (const name of ['seed1.pem', 'seed2.pem', 'seed3.pem']) {
    assert.equal(read(`desktop/session/${name}`), read(`messenger/android/app/src/main/assets/session/${name}`));
  }
});

const LIB = process.env.SESSION_LIB ?? '';
test('with Session’s own library: an account made, its words, brought back the same', { skip: !LIB || !existsSync(LIB) }, async () => {
  const dir = mkdtempSync(join(tmpdir(), 'erevos-session-lib-'));
  const key = randomBytes(32).toString('hex');
  const call = (e: Engine, op: string, a: Obj = {}) => new Promise<Obj>((resolve) => e.call.async(op, JSON.stringify(a), (_err, t) => resolve(JSON.parse(t) as Obj)));
  const a = new eng.SessionEngine(LIB);
  a.init(join(dir, 'a'), key);
  const made = (await call(a, 'create', { name: 'A' })) as { ok: { id: string; words: string } };
  const b = new eng.SessionEngine(LIB);
  b.init(join(dir, 'b'), key);
  assert.equal(((await call(b, 'restore', { words: made.ok.words })) as { ok: { id: string } }).ok.id, made.ok.id);
  assert.deepEqual(await call(b, 'restore', { words: made.ok.words }), { error: 'there is already a Session account here' });
  assert.equal(readdirSync(join(dir, 'b')).includes('state.bin'), true);
  rmSync(dir, { recursive: true, force: true });
});
