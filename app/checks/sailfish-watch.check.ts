// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// The helper of Erevos+ on Sailfish OS (sailfish/watch), which says that messages came while the app
// is closed, built for this computer and run as the phone runs it, over D-Bus: against a real relay
// for Erevos's own queues and for what a Matrix server pushes, and against small Nostr servers that
// fail as servers do: one that takes the connection and says nothing, one that cuts it halfway, one
// that asks who reads. And the package's names in each edition (sailfish/set-edition.mjs), so that
// the two apps never touch each other's data on one phone.
// The helper's part is skipped, with a note, where there is no Qt 5 or D-Bus to build and run it
// (Debian, Ubuntu: apt install qtbase5-dev qt5-qmake libssl-dev dbus).
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { spawn, spawnSync, type ChildProcess } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer, type Server, type Socket } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, before, test } from 'node:test';

import { createQueue, relayKey, sendMessage, toHex } from '../lib/relay';
import { ready as relayReady, relayNote, startRelay } from './real-relay';

const SAILFISH = join(import.meta.dirname, '..', '..', 'sailfish');
const work = mkdtempSync(join(tmpdir(), 'erevos-sailfish-'));
const folder = join(work, 'plus');

// The package's folder as it is in git: not the web build or an RPM made in it, which are large.
const PARTS = ['set-edition.mjs', 'edition.pri', 'erevos.pro', 'erevos.desktop', 'rpm', 'qml', 'data', 'src', 'watch'];
for (const part of PARTS) cpSync(join(SAILFISH, part), join(folder, part), { recursive: true });
const made = spawnSync(process.execPath, [join(folder, 'set-edition.mjs'), 'plus'], { encoding: 'utf8' });

const has = (program: string) => spawnSync('sh', ['-c', `command -v ${program}`]).status === 0;
const canBuild = ['qmake', 'make', 'g++', 'dbus-daemon', 'dbus-send'].every(has) && spawnSync('qmake', ['-query', 'QT_VERSION'], { encoding: 'utf8' }).stdout.startsWith('5.');
if (!canBuild) console.log('Skipping the Sailfish helper: it needs Qt 5 and D-Bus (qtbase5-dev, qt5-qmake, libssl-dev, dbus)');
relayNote('the Sailfish helper at a relay');

const running: ChildProcess[] = [];
let bus = '';

before(async () => {
  if (!canBuild) return;
  const build = join(folder, 'build');
  mkdirSync(build);
  const qmake = spawnSync('qmake', ['CONFIG+=watch_test', join(folder, 'watch', 'erevos-watch.pro')], { cwd: build, encoding: 'utf8' });
  assert.equal(qmake.status, 0, qmake.stderr);
  const make = spawnSync('make', ['-s', '-j2'], { cwd: build, encoding: 'utf8' });
  assert.equal(make.status, 0, make.stderr);
  const daemon = spawn('dbus-daemon', ['--session', '--nofork', '--print-address=1'], { stdio: ['ignore', 'pipe', 'ignore'] });
  running.push(daemon);
  bus = await new Promise<string>((said) => daemon.stdout!.once('data', (data: Buffer) => said(data.toString().trim())));
});

after(() => {
  for (const one of running) one.kill();
  rmSync(work, { recursive: true, force: true });
});

const until = async (what: string, ok: () => boolean, ms = 8000) => {
  for (const end = Date.now() + ms; !ok(); ) {
    if (Date.now() > end) assert.fail(`never: ${what}`);
    await new Promise((r) => setTimeout(r, 20));
  }
};
const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** The helper, as D-Bus starts it on the phone: `said` holds what it would show and ring. */
class Helper {
  readonly said: string[] = [];
  private readonly child: ChildProcess;
  ended = false;

  constructor(env: Record<string, string> = {}) {
    this.child = spawn(join(folder, 'build', 'erevos-plus-watch'), {
      env: {
        ...process.env,
        DBUS_SESSION_BUS_ADDRESS: bus,
        EREVOS_WATCH_TEST_CALLER: spawnSync('sh', ['-c', 'readlink -f "$(command -v dbus-send)"'], { encoding: 'utf8' }).stdout.trim(),
        // Minutes on a phone.
        EREVOS_WATCH_TEST_SETTLE: '150',
        EREVOS_WATCH_TEST_PAUSE: '150',
        EREVOS_WATCH_TEST_SILENT: '700',
        // The notice says each count at once, but where the check is of that.
        EREVOS_WATCH_TEST_TELL: '0',
        ...env,
      },
      stdio: ['ignore', 'pipe', 'ignore'],
    });
    running.push(this.child);
    this.child.stdout!.on('data', (data: Buffer) => this.said.push(...data.toString().split('\n').filter(Boolean)));
    this.child.on('exit', () => (this.ended = true));
  }

  /** Calls it as the app does; false when it answers false, or not at all. */
  call(method: 'watch' | 'front' | 'stop', argument?: string): Promise<boolean> {
    const args = ['--session', '--print-reply', '--dest=app.erevos.plus.watch', '/app/erevos/plus/watch', `app.erevos.Watch.${method}`, ...(argument ? [argument] : [])];
    return new Promise((done) => {
      const send = spawn('dbus-send', args, { env: { ...process.env, DBUS_SESSION_BUS_ADDRESS: bus }, stdio: ['ignore', 'pipe', 'ignore'] });
      let out = '';
      send.stdout.on('data', (data: Buffer) => (out += data.toString()));
      send.on('exit', (code) => done(code === 0 && !out.includes('boolean false')));
    });
  }

  /** On the bus, with `list` to wait on, and the app out of sight. */
  async away(list: unknown): Promise<void> {
    for (const end = Date.now() + 5000; !(await this.call('front', 'boolean:true')); ) if (Date.now() > end) assert.fail('the helper never came on the bus');
    assert.equal(await this.watch(list), true);
    await this.call('front', 'boolean:false');
  }

  watch(list: unknown): Promise<boolean> {
    return this.call('watch', `string:${JSON.stringify(list)}`);
  }

  async end(): Promise<void> {
    this.child.kill();
    await until('the helper ended', () => this.ended);
  }
}

const words = { title: 'Erevos+', messages: ['1 new message', '2 new messages', '3 new messages', 'many'], call: 'Incoming call' };
const ME = 'ab'.repeat(32);

type Event = { id: string; pubkey: string; created_at: number; kind: number; tags: string[][]; content: string; sig: string };
const now = () => Math.floor(Date.now() / 1000);
const wrap = (more: Partial<Event> = {}): Event => ({
  id: randomBytes(32).toString('hex'),
  pubkey: randomBytes(32).toString('hex'),
  created_at: now() - 3600,
  kind: 1059,
  tags: [['p', ME]],
  content: 'x'.repeat(300),
  sig: '0'.repeat(128),
  ...more,
});

/** A small Nostr server (NIP-01) over a real WebSocket, which can fail as `way` says. */
class NostrServer {
  readonly kept: Event[] = [];
  /** Every frame that came, in order. */
  readonly heard: unknown[][] = [];
  /** What each answer to a ping of its own held. */
  readonly pongs: string[] = [];
  connections = 0;
  /** 'silent': takes the connection and says nothing; 'mute': opens the WebSocket and answers nothing after; 'asks': gives sealed messages only to who proves the key. */
  way: 'well' | 'silent' | 'mute' | 'asks' = 'well';
  url = '';
  private server!: Server;
  private readonly open = new Set<Socket>();
  private readonly subs = new Map<Socket, Set<string>>();

  async start(): Promise<this> {
    this.server = createServer((socket) => {
      this.connections++;
      this.open.add(socket);
      this.subs.set(socket, new Set());
      socket.on('error', () => undefined);
      socket.on('close', () => {
        this.open.delete(socket);
        this.subs.delete(socket);
      });
      let greeted = false;
      let buffer: Buffer = Buffer.alloc(0);
      socket.on('data', (data) => {
        if (this.way === 'silent') return;
        buffer = Buffer.concat([buffer, data as Buffer]);
        if (!greeted) {
          if (!buffer.includes('\r\n\r\n')) return;
          const key = /Sec-WebSocket-Key: *(.+)\r\n/i.exec(buffer.toString())?.[1]?.trim() ?? '';
          const accept = createHash('sha1').update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest('base64');
          socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
          greeted = true;
          buffer = buffer.subarray(buffer.indexOf('\r\n\r\n') + 4);
          if (this.way === 'asks') this.say(socket, ['AUTH', 'challenge']);
        }
        for (;;) {
          if (buffer.length < 6 || this.way === 'mute') return;
          let length = buffer[1] & 0x7f;
          let at = 2;
          if (length === 126) {
            length = buffer.readUInt16BE(2);
            at = 4;
          }
          if (buffer.length < at + 4 + length) return;
          const mask = buffer.subarray(at, at + 4);
          const payload = Buffer.from(buffer.subarray(at + 4, at + 4 + length).map((byte, i) => byte ^ mask[i % 4]));
          const opcode = buffer[0] & 0x0f;
          buffer = buffer.subarray(at + 4 + length);
          if (opcode === 9) this.frame(socket, 10, payload);
          if (opcode === 10) this.pongs.push(payload.toString());
          if (opcode === 1) this.take(socket, JSON.parse(payload.toString()) as unknown[]);
        }
      });
    });
    await new Promise<void>((done) => this.server.listen(0, '127.0.0.1', done));
    const address = this.server.address();
    this.url = `ws://127.0.0.1:${typeof address === 'object' && address ? address.port : 0}`;
    return this;
  }

  get connected(): number {
    return this.open.size;
  }

  private frame(socket: Socket, opcode: number, payload: Buffer): void {
    const head = payload.length < 126 ? Buffer.of(0x80 | opcode, payload.length) : Buffer.of(0x80 | opcode, 126, payload.length >> 8, payload.length & 0xff);
    socket.write(Buffer.concat([head, payload]));
  }

  private say(socket: Socket, said: unknown[]): void {
    this.frame(socket, 1, Buffer.from(JSON.stringify(said)));
  }

  private take(socket: Socket, said: unknown[]): void {
    this.heard.push(said);
    const [type, id, filter] = said as [string, string, { kinds: number[]; '#p': string[]; since?: number; limit?: number }];
    if (type === 'CLOSE') this.subs.get(socket)?.delete(id);
    if (type !== 'REQ') return;
    if (this.way === 'asks') return this.say(socket, ['CLOSED', id, 'auth-required: who are you?']);
    this.subs.get(socket)?.add(id);
    const found = this.kept.filter((e) => filter.kinds.includes(e.kind) && e.created_at >= (filter.since ?? 0));
    for (const event of filter.limit === 0 ? [] : found) this.say(socket, ['EVENT', id, event]);
    this.say(socket, ['EOSE', id]);
  }

  /** `event` comes to the server: kept, and given to who listens now. */
  comes(event: Event): void {
    this.kept.push(event);
    for (const socket of this.open) if (this.subs.get(socket)?.has('live')) this.say(socket, ['EVENT', 'live', event]);
  }

  /** Pings everyone connected, all at once. */
  ping(payloads: Buffer[]): void {
    const frames = Buffer.concat(payloads.map((p) => (p.length < 126 ? Buffer.concat([Buffer.of(0x89, p.length), p]) : Buffer.concat([Buffer.of(0x89, 126, p.length >> 8, p.length & 0xff), p]))));
    for (const socket of this.open) socket.write(frames);
  }

  /** Every connection breaks, with no goodbye. */
  cut(): void {
    for (const socket of this.open) socket.destroy();
  }

  /** Whether it was asked for what it keeps, `times` times. */
  asked(times = 1): boolean {
    return this.heard.filter((said) => said[0] === 'CLOSE' && said[1] === 'kept').length >= times;
  }

  stop(): void {
    this.cut();
    this.server.close();
  }
}

const listFor = (servers: NostrServer[], waits: unknown[] = []) => ({ words, waits, nostr: { key: ME, servers: servers.map((s) => ({ url: s.url, kinds: [1059, 4] })) } });
const notices = (helper: Helper) => helper.said.filter((line) => line.startsWith('notice: '));

test('Nostr: what comes while the app is closed is counted once, from whichever server, and only what is for this key', { skip: !canBuild }, async () => {
  const [a, b] = [await new NostrServer().start(), await new NostrServer().start()];
  a.kept.push(wrap());
  const helper = new Helper();
  try {
    await helper.away(listFor([a, b]));
    await until('both servers gave what they keep', () => a.asked() && b.asked());
    // What was there already, the app read.
    assert.deepEqual(notices(helper), []);
    const first = wrap();
    a.comes(first);
    b.comes(first);
    await until('one message told of', () => notices(helper).length > 0);
    await pause(150);
    assert.deepEqual(notices(helper), ['notice: Erevos+ / 1 new message']);
    // Someone else's, one's own old message, another kind, one from long ago given again, and no event at all.
    a.comes(wrap({ tags: [['p', 'cd'.repeat(32)]] }));
    a.comes(wrap({ kind: 4, pubkey: ME, created_at: now() }));
    a.comes(wrap({ kind: 1 }));
    a.comes(wrap({ created_at: now() - 5 * 24 * 3600 }));
    a.comes({ id: 'not hex' } as unknown as Event);
    a.comes(null as unknown as Event);
    b.comes(wrap({ kind: 4, created_at: now() }));
    await until('the old private message told of', () => notices(helper).length > 1);
    await pause(150);
    assert.deepEqual(notices(helper).slice(1), ['notice: Erevos+ / 2 new messages']);
    // It asks with the public key alone, and never says who it is nor sends anything.
    for (const said of [...a.heard, ...b.heard]) assert.ok(said[0] === 'REQ' || said[0] === 'CLOSE', JSON.stringify(said));
    // The app comes back: the notice goes, and it listens no more.
    await helper.call('front', 'boolean:true');
    await until('disconnected', () => a.connected === 0 && b.connected === 0);
    assert.equal(notices(helper).at(-1), 'notice: none');
  } finally {
    await helper.end();
    a.stop();
    b.stop();
  }
});

test('a server or a stranger that sends without end makes the notice sound no more than every few seconds, and loses none of the count', { skip: !canBuild }, async () => {
  const server = await new NostrServer().start();
  const helper = new Helper({ EREVOS_WATCH_TEST_TELL: '1200', EREVOS_WATCH_TEST_BEAT: '300' });
  try {
    await helper.away(listFor([server]));
    await until('it gave what it keeps', () => server.asked());
    server.comes(wrap());
    await until('the first told of at once', () => notices(helper).length === 1, 1000);
    for (let i = 0; i < 40; i++) server.comes(wrap());
    await pause(500);
    assert.deepEqual(notices(helper), ['notice: Erevos+ / 1 new message']);
    await until('the rest told of together', () => notices(helper).length === 2);
    assert.equal(notices(helper)[1], 'notice: Erevos+ / many');
    // Erevos opens while more waits to be told of: it says nothing later, and counts from one again.
    server.comes(wrap());
    await helper.call('front', 'boolean:true');
    await pause(1500);
    assert.deepEqual(notices(helper).slice(2), ['notice: none']);
    await helper.call('front', 'boolean:false');
    await until('it gave what it keeps again', () => server.asked(2));
    server.comes(wrap());
    await until('told of at once', () => notices(helper).length === 4, 1000);
    assert.equal(notices(helper)[3], 'notice: Erevos+ / 1 new message');
  } finally {
    await helper.end();
    server.stop();
  }
});

test('a server that pings without end gets one answer to all that came together, and one that breaks the protocol is let go of', { skip: !canBuild }, async () => {
  const server = await new NostrServer().start();
  const helper = new Helper();
  try {
    await helper.away(listFor([server]));
    await until('it gave what it keeps', () => server.asked());
    server.ping(Array.from({ length: 2000 }, (_, i) => Buffer.from(`p${i}`)));
    await until('the newest answered', () => server.pongs.at(-1) === 'p1999');
    assert.ok(server.pongs.length < 100, `${server.pongs.length} answers`);
    server.comes(wrap());
    await until('still listening', () => notices(helper).length === 1);
    assert.equal(server.connections, 1);
    // No ping may be this long: the connection ends, and is made again.
    server.ping([Buffer.alloc(126)]);
    await until('made again', () => server.connections === 2);
    await until('it asked again', () => server.asked(2));
    server.comes(wrap());
    await until('told of there too', () => notices(helper).length === 2);
  } finally {
    await helper.end();
    server.stop();
  }
});

test('Nostr: a connection cut halfway is made again, and what came meanwhile is told of, once', { skip: !canBuild }, async () => {
  const server = await new NostrServer().start();
  server.kept.push(wrap(), wrap());
  const helper = new Helper();
  try {
    await helper.away(listFor([server]));
    await until('it gave what it keeps', () => server.asked());
    server.cut();
    // Its times say hours ago, as a sealed message's do (NIP-17), though they came just now.
    server.kept.push(wrap({ created_at: now() - 40 * 3600 }), wrap());
    await until('told of both', () => notices(helper).length > 0);
    assert.deepEqual(notices(helper), ['notice: Erevos+ / 2 new messages']);
    await until('it asked again', () => server.asked(2));
    server.cut();
    await until('it asked a third time', () => server.asked(3));
    await pause(150);
    assert.deepEqual(notices(helper), ['notice: Erevos+ / 2 new messages']);
    server.comes(wrap());
    await until('told of the third', () => notices(helper).length > 1);
    assert.equal(notices(helper).at(-1), 'notice: Erevos+ / 3 new messages');
  } finally {
    await helper.end();
    server.stop();
  }
});

test('Nostr: a server that takes the connection and says nothing is let go of and tried again, and holds up no other', { skip: !canBuild }, async () => {
  const [silent, well] = [await new NostrServer().start(), await new NostrServer().start()];
  silent.way = 'silent';
  const helper = new Helper();
  try {
    await helper.away(listFor([silent, well]));
    await until('the other gave what it keeps', () => well.asked());
    well.comes(wrap());
    await until('told of', () => notices(helper).length === 1);
    await until('the silent one tried again', () => silent.connections >= 2);
    silent.way = 'well';
    await until('it answers now', () => silent.asked());
    silent.comes(wrap());
    await until('told of too', () => notices(helper).at(-1) === 'notice: Erevos+ / 2 new messages');
  } finally {
    await helper.end();
    silent.stop();
    well.stop();
  }
});

test('Nostr: a connection that died without a word is found by the next look, and made again', { skip: !canBuild }, async () => {
  const server = await new NostrServer().start();
  const helper = new Helper({ EREVOS_WATCH_TEST_BEAT: '300' });
  try {
    await helper.away(listFor([server]));
    await until('it gave what it keeps', () => server.asked());
    await pause(1000);
    assert.equal(server.connections, 1, 'a server that answers is left alone');
    server.way = 'silent';
    await until('made again', () => server.connections >= 2);
  } finally {
    await helper.end();
    server.stop();
  }
});

test('Nostr: a server that asks who reads is told nothing and not pressed', { skip: !canBuild }, async () => {
  const server = await new NostrServer().start();
  server.way = 'asks';
  const helper = new Helper({ EREVOS_WATCH_TEST_PAUSE: '60000' });
  try {
    await helper.away(listFor([server]));
    await until('asked, and refused', () => server.heard.length > 0 && server.connected === 0);
    await pause(300);
    assert.equal(server.connections, 1);
    assert.ok(server.heard.every((said) => said[0] === 'REQ'));
    assert.deepEqual(notices(helper), []);
  } finally {
    await helper.end();
    server.stop();
  }
});

test('given twice at once, or anew as a queue changes, it keeps one connection to each server; a list that is none changes nothing; and locked, it forgets it all and ends', { skip: !canBuild }, async () => {
  const server = await new NostrServer().start();
  const helper = new Helper();
  try {
    const list = listFor([server]);
    await helper.away(list);
    await Promise.all([helper.watch(list), helper.watch(list), helper.call('front', 'boolean:false')]);
    await until('it gave what it keeps', () => server.asked());
    const other = await new NostrServer().start();
    // The queues change, the Nostr servers do not: they stay connected.
    assert.equal(await helper.watch({ ...list, waits: [{ url: other.url, key: '', queues: ['0'.repeat(48)] }] }), true);
    await until('the queue is asked for', () => other.connections > 0);
    assert.equal(server.connections, 1);
    other.stop();
    const servers = list.nostr.servers;
    for (const nostr of [
      'x',
      { key: ME.toUpperCase(), servers },
      { key: ME.slice(2), servers },
      { key: ME, servers: [] },
      { key: ME, servers: Array.from({ length: 9 }, () => servers[0]) },
      { key: ME, servers: [{ url: 'https://example.org', kinds: [1059] }] },
      { key: ME, servers: [{ url: server.url, kinds: [1] }] },
      { key: ME, servers: [{ url: server.url, kinds: [] }] },
    ])
      assert.equal(await helper.watch({ words, waits: [], nostr }), false, JSON.stringify(nostr));
    server.comes(wrap());
    await until('told of: the list it had still stands', () => notices(helper).length === 1);
    await helper.call('stop');
    await until('disconnected', () => server.connected === 0);
    await until('it ended', () => helper.ended);
    assert.equal(notices(helper).at(-1), 'notice: none');
  } finally {
    if (!helper.ended) await helper.end();
    server.stop();
  }
});

test('at a relay: a message in a queue, and a Matrix server’s push for one, are told of; a relay that says nothing is tried again', { skip: !canBuild || !relayReady }, async () => {
  const url = await startRelay(false, '', true);
  const [own, matrix] = [await createQueue({ url }), await createQueue({ url })];
  const helper = new Helper();
  const silent = await new NostrServer().start();
  silent.way = 'silent';
  try {
    await helper.away({
      words,
      waits: [
        { url: silent.url, key: '', queues: ['0'.repeat(48)] },
        { url, key: '', queues: [toHex(own.recipientId), toHex(matrix.recipientId)] },
      ],
    });
    await pause(300);
    await sendMessage({ url }, own.senderId, new Uint8Array(40));
    await until('the message told of', () => notices(helper).length === 1);
    assert.equal(notices(helper)[0], 'notice: Erevos+ / 1 new message');
    // As a homeserver posts it, in the format that says no words (lib/matrix-push.ts).
    const gateway = `${url.replace('ws://', 'http://')}/_matrix/push/v1/notify`;
    const push = { notification: { event_id: '$e', room_id: '!r', counts: { unread: 1 }, devices: [{ app_id: 'app.erevos', pushkey: toHex(matrix.senderId) }] } };
    assert.equal((await fetch(gateway, { method: 'POST', body: JSON.stringify(push), headers: { 'Content-Type': 'application/json' } })).status, 200);
    await until('the push told of', () => notices(helper).length === 2);
    assert.equal(notices(helper)[1], 'notice: Erevos+ / 2 new messages');
    await until('the silent relay tried again', () => silent.connections >= 2);
  } finally {
    await helper.end();
    silent.stop();
  }
});

test('at a relay with a key: a message is told of through its channel; one that proves another key is asked nothing, and one that never proves its key is let go of', { skip: !canBuild || !relayReady }, async () => {
  const [keyed, other] = [await startRelay(true), await startRelay(true)];
  const key = toHex((await relayKey({ url: keyed }))!);
  const wrong = key.replace(/^../, (byte) => (byte === '00' ? '11' : '00'));
  const queues = [await createQueue({ url: keyed }), await createQueue({ url: other })];
  const helper = new Helper();
  const mute = await new NostrServer().start();
  mute.way = 'mute';
  try {
    await helper.away({
      words,
      waits: [
        { url: mute.url, key, queues: ['0'.repeat(48)] },
        { url: keyed, key, queues: [toHex(queues[0].recipientId)] },
        { url: other, key: wrong, queues: [toHex(queues[1].recipientId)] },
      ],
    });
    await pause(300);
    await sendMessage({ url: keyed }, queues[0].senderId, new Uint8Array(40));
    await until('the one through the channel told of', () => notices(helper).length === 1);
    await sendMessage({ url: other }, queues[1].senderId, new Uint8Array(40));
    await until('the mute one tried again', () => mute.connections >= 2);
    await pause(300);
    assert.deepEqual(notices(helper), ['notice: Erevos+ / 1 new message']);
  } finally {
    await helper.end();
    mute.stop();
  }
});

test('a call rings at once, whatever the notice of messages waits for', { skip: !canBuild || !relayReady }, async () => {
  const url = await startRelay(false, '', true);
  const queue = await createQueue({ url });
  const helper = new Helper({ EREVOS_WATCH_TEST_TELL: '4000' });
  try {
    await helper.away({ words, waits: [{ url, key: '', queues: [toHex(queue.recipientId)] }] });
    await pause(300);
    await sendMessage({ url }, queue.senderId, new Uint8Array(40));
    await until('the first told of', () => notices(helper).length === 1);
    await sendMessage({ url }, queue.senderId, new Uint8Array(40));
    await sendMessage({ url }, queue.senderId, new Uint8Array(40), 'ring');
    await until('it rings', () => helper.said.includes('ring: Erevos+ / Incoming call'), 2000);
    assert.equal(notices(helper).length, 1);
    await until('the rest told of', () => notices(helper).length === 2);
  } finally {
    await helper.end();
  }
});

// ---- The two apps on one phone.

const read = (...at: string[]) => readFileSync(join(...at), 'utf8');
const files = (at: string): string[] => readdirSync(at, { recursive: true, withFileTypes: true }).flatMap((e) => (e.isFile() ? [join(e.parentPath, e.name).slice(at.length + 1)] : []));

test('Erevos+ is a package of its own: no file, D-Bus name, service or notice of Erevos’s in it, and none missing', () => {
  assert.equal(made.status, 0, made.stderr);
  const spec = read(folder, 'rpm', 'erevos-plus.spec');
  assert.match(spec, /^Name: +erevos-plus$/m);
  assert.match(spec, /^URL: +https:\/\/github\.com\/azzinder\/ErevosPlus$/m);
  // Each path the package has says Erevos+'s name.
  const paths = spec.slice(spec.indexOf('%files')).split('\n').filter((line) => /^(%\{|\/)/.test(line));
  assert.ok(paths.length >= 10);
  for (const path of paths) assert.ok(path.includes('%{name}') || /erevos-plus|app\.erevos\.plus/.test(path), path);
  const of = (at: string) => files(at).filter((name) => /^(data|watch\/data|rpm|qml)\/|\.desktop$/.test(name));
  assert.deepEqual(
    of(folder).filter((name) => /erevos/.test(name) && !/erevos-plus|app\.erevos\.plus/.test(name)),
    [],
  );
  assert.equal(of(folder).length, of(SAILFISH).length);
  for (const name of of(folder)) assert.ok(!/\berevos\b(?!-plus|\.plus)|\bErevos\b(?!\+|Plus)/.test(read(folder, name).replace(/^(#|\/\/) SPDX.*$/gm, '')), name);
  // What the package names is there.
  for (const service of ['data/app.erevos.plus.service', 'watch/data/app.erevos.plus.watch.service']) assert.ok(read(folder, service).includes(`Name=${service.split('/').at(-1)!.replace('.service', '')}\n`));
  assert.match(read(folder, 'watch/data/app.erevos.plus.watch.service'), /^SystemdService=erevos-plus-watch\.service$/m);
  assert.match(read(folder, 'watch/data/erevos-plus-watch.service'), /^BusName=app\.erevos\.plus\.watch$/m);
  assert.match(read(folder, 'erevos-plus.desktop'), /^Name=Erevos\+\nComment=.*\nIcon=erevos-plus\nExec=erevos-plus$/m);
  assert.match(read(folder, 'edition.pri'), /^EREVOS_PROGRAM = erevos-plus\nEREVOS_SERVICE = app\.erevos\.plus$/m);
  // Asked for the plain Erevos once it is Erevos+, it says so instead of mixing them.
  assert.notEqual(spawnSync(process.execPath, [join(folder, 'set-edition.mjs'), 'erevos']).status, 0);
  // Asked again, as after a run cut short, it changes nothing.
  assert.equal(spawnSync(process.execPath, [join(folder, 'set-edition.mjs'), 'plus']).status, 0);
  assert.equal(read(folder, 'rpm', 'erevos-plus.spec'), spec);
});

test('the names in the code are apart too, and only in edition.h', () => {
  const edition = read(SAILFISH, 'src', 'edition.h');
  const of = (text: string) => Object.fromEntries([...text.matchAll(/^#define (EREVOS_[A-Z_]+) (.+)$/gm)].map((m) => [m[1], m[2]]));
  const [plus, plain] = edition.split('#else');
  const [a, b] = [of(plus), of(plain)];
  assert.deepEqual(Object.keys(a).filter((name) => name !== 'EREVOS_EDITION_H'), Object.keys(b));
  for (const name of Object.keys(b)) assert.notEqual(a[name], b[name], name);
  // The plain Erevos keeps the names it always had: its data is in the folder they name.
  assert.deepEqual(b, { EREVOS_PROGRAM: '"erevos"', EREVOS_APP_NAME: '"Erevos"', EREVOS_SERVICE: '"app.erevos"', EREVOS_OBJECT: '"/app/erevos"', EREVOS_PORT: '47823' });
  for (const file of ['src/main.cpp', 'src/shellserver.cpp', 'src/watchlink.cpp', 'watch/src/main.cpp', 'watch/src/watcher.cpp', 'watch/src/alerts.cpp']) {
    const code = read(SAILFISH, file).replace(/^\s*\/\/.*$/gm, '');
    assert.ok(!/"\/?(app[./])?erevos(-watch)?"|"\/Erevos"|47823/.test(code.replace('QStringLiteral("app.erevos"), QStringLiteral("show")', '')), file);
  }
});

test('the release builds the RPM with sailfish on, never with the bridge, and publishes it only once it is made', () => {
  const release = read(SAILFISH, '..', '.github', 'workflows', 'erevosgram.yml');
  const made = read(SAILFISH, '..', '.github', 'workflows', 'erevosplus-sailfish.yml');
  assert.match(release, /\n {2}sailfish:\n {4}if: \$\{\{ inputs\.sailfish && !inputs\.bridge \}\}\n {4}uses: \.\/\.github\/workflows\/erevosplus-sailfish\.yml\n/);
  assert.match(release, /\n {2}publish:\n {4}needs: \[[^\]]*\bsailfish\b[^\]]*\]\n/);
  assert.match(release, /&& \(!inputs\.sailfish \|\| inputs\.bridge \|\| needs\.sailfish\.result == 'success'\) \}\}/);
  assert.match(release, /- if: \$\{\{ inputs\.sailfish && !inputs\.bridge \}\}\n {8}uses: actions\/download-artifact@[0-9a-f]{40} # v4\.3\.0\n {8}with:\n {10}name: erevosplus-sailfish\n {10}path: sailfish-files\n/);
  // Among the files before their sums are taken, and in the notes by the name Check for updates takes.
  assert.ok(release.indexOf('mv sailfish-files/* files/') < release.indexOf('(cd files && sha256sum * > SHA256SUMS'));
  assert.match(release, /SAILFISH_NOTE='- \*\*Sailfish OS\*\* 5 \(64-bit\): open erevos-plus-sailfish-aarch64\.rpm /);
  assert.match(made, /cp "\$f" up\/erevos-plus-sailfish-aarch64\.rpm/);
  assert.match(made, /\n {6}EREVOS_EDITION: plus\n/);
  // It is handed no secret, and writes nowhere.
  assert.doesNotMatch(made, /secrets[.:]|contents: write/);
  // The version as RPM has it, in the spec set-edition.mjs makes.
  const set = /sed -i "(s\/\^Version[^"]*)" rpm\/erevos-plus\.spec/.exec(made)?.[1];
  assert.ok(set);
  const spec = join(work, 'version.spec');
  cpSync(join(folder, 'rpm', 'erevos-plus.spec'), spec);
  for (const [version, as] of [['3.1.2', '3.1.2'], ['3.1.2-rc.1', '3.1.2~rc.1']]) {
    const run: { status: number | null; stderr: string } = spawnSync('bash', ['-ec', `sed -i "${set}" "$SPEC"`], { env: { ...process.env, EREVOS_VERSION: version, SPEC: spec }, encoding: 'utf8' });
    assert.equal(run.status, 0, run.stderr);
    assert.equal(/^Version: +(.*)$/m.exec(read(spec))?.[1], as);
  }
});

test('build-web.sh makes the page and the shell around it of one edition, again after a build that stopped halfway', () => {
  // A copy of what it reads, with npm and Expo played: Expo writes a page, and says which edition it was asked for.
  const root = join(work, 'root');
  for (const part of PARTS) cpSync(join(SAILFISH, part), join(root, 'sailfish', part), { recursive: true });
  for (const name of ['build-web.sh', 'polyfills.js']) cpSync(join(SAILFISH, name), join(root, 'sailfish', name));
  cpSync(join(SAILFISH, '..', 'brand', 'png', 'sailfish'), join(root, 'brand', 'png', 'sailfish'), { recursive: true });
  mkdirSync(join(root, 'app', 'scripts'), { recursive: true });
  writeFileSync(join(root, 'app', 'scripts', 'build-web-core.mjs'), 'if (!process.env.EREVOS_EDITION) process.exit(1);\n');
  const bin = join(work, 'bin');
  mkdirSync(bin);
  writeFileSync(join(bin, 'npm'), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
  writeFileSync(join(bin, 'npx'), `#!/bin/sh\n[ -z "$BREAK" ] || exit 1\nfor out; do :; done\nmkdir -p "$out/core"\n: > "$out/core/erevos_ffi_bg.wasm"\nprintf '<title>%s %s</title><script src="/_expo/a.js"></script>' "$EREVOS_EDITION" "$EXPO_PUBLIC_SHELL" > "$out/index.html"\n`, { mode: 0o755 });
  const build = (env: Record<string, string>) => spawnSync('sh', [join(root, 'sailfish', 'build-web.sh')], { env: { ...process.env, EREVOS_EDITION: '', ...env, PATH: `${bin}:${process.env.PATH}` }, encoding: 'utf8' });
  // Broken off in the middle, and run again, twice: Erevos+, as the app's own build is unless told otherwise.
  assert.notEqual(build({ BREAK: '1' }).status, 0);
  for (let i = 0; i < 2; i++) {
    const run = build({});
    assert.equal(run.status, 0, run.stderr);
    assert.match(read(root, 'sailfish', 'web', 'index.html'), /^<title>plus sailfish<\/title><script src="\/polyfills\.js"><\/script>\n {2}<script src="\/_expo\/a\.js">/);
    assert.deepEqual(readdirSync(join(root, 'sailfish', 'rpm')), ['erevos-plus.spec']);
    assert.deepEqual(readdirSync(join(root, 'sailfish', 'icons', '172x172')), ['erevos-plus.png']);
  }
  // The other edition is not mixed into it: said so, and nothing built.
  assert.notEqual(build({ EREVOS_EDITION: 'erevos' }).status, 0);
  assert.notEqual(build({ EREVOS_EDITION: 'lite' }).status, 0);
  assert.match(read(root, 'sailfish', 'web', 'index.html'), /<title>plus /);
  // The plain Erevos from a clean folder, all by its own names.
  rmSync(join(root, 'sailfish'), { recursive: true });
  for (const part of PARTS) cpSync(join(SAILFISH, part), join(root, 'sailfish', part), { recursive: true });
  for (const name of ['build-web.sh', 'polyfills.js']) cpSync(join(SAILFISH, name), join(root, 'sailfish', name));
  assert.equal(build({ EREVOS_EDITION: 'erevos' }).status, 0);
  assert.match(read(root, 'sailfish', 'web', 'index.html'), /<title>erevos sailfish</);
  assert.deepEqual([readdirSync(join(root, 'sailfish', 'rpm')), readdirSync(join(root, 'sailfish', 'icons', '86x86'))], [['erevos.spec'], ['erevos.png']]);
});
