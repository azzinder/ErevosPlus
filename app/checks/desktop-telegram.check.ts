// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Telegram in Erevos+ on a computer (desktop/telegram.js), with a TDLib of the checks' own: each
// space's client gets its parameters and its proxy before it connects, an answer goes back to the
// request that asked, updates wait for the page without those it has no use for, a client asked to
// open while it closes opens once it has, a wiped one leaves nothing, a sign-in goes into a backup
// and back, and the page is shown no file outside the slots' folder.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

type Update = { slot: string; updates: string[] };
type TelegramType = {
  open(slot: string, key: Buffer, lang: string, proxy: string): void;
  send(slot: string, request: string): Promise<string>;
  close(slot: string): void;
  wipe(slot: string): void;
  slots(): string[];
  signIn(slot: string): string | null;
  putSignIn(slot: string, signIn: string): boolean;
  updatesAfter(after: number): Promise<{ after: number; batches: Update[] }>;
  holds(file: string): boolean;
  dirOf(slot: string): string;
  quit(): void;
  clients(): number;
  whenClosed(ms: number): Promise<boolean>;
};
const require = createRequire(import.meta.url);
const { Telegram, dropDownloads, findTelegram, refusedRequest } = require('../../desktop/telegram.js') as {
  dropDownloads: (root: string) => void;
  refusedRequest: (text: string, where: { slotDir: string; out: string; picked: Set<string> }) => string;
  Telegram: new (root: string, library: string, keys: { apiId: number; apiHash: string }, version: string, td: unknown) => TelegramType;
  findTelegram: (appPath: string, resourcesPath: string) => unknown;
};

/** A TDLib that keeps what it is sent, and says what the check gives it, one text at a time. */
function fakeTd() {
  let next = 1;
  const sent: { id: number; request: Record<string, unknown> }[] = [];
  const said: string[] = [];
  let waiting: ((error: unknown, text: string | null) => void) | null = null;
  const td = {
    create: () => next++,
    send: (id: number, text: string) => sent.push({ id, request: JSON.parse(text) as Record<string, unknown> }),
    receive: Object.assign(() => null, {
      async: (_timeout: number, done: (error: unknown, text: string | null) => void) => {
        const text = said.shift();
        if (text !== undefined) setImmediate(() => done(null, text));
        else waiting = done;
      },
    }),
    execute: () => null,
  };
  const say = (o: Record<string, unknown>) => {
    const text = JSON.stringify(o);
    if (waiting) {
      const w = waiting;
      waiting = null;
      setImmediate(() => w(null, text));
    } else said.push(text);
  };
  return { td, sent, say };
}

const SLOT = 'a1b2c3d4e5f60718';
const KEYS = { apiId: 12345, apiHash: '0123456789abcdef0123456789abcdef' };
// Waits until `ready` holds, as the fake TDLib's answers are taken, for at most five seconds: no
// fixed wait a busy computer may outlast (#12 of the 12-20 AI-assisted security review).
async function until(ready: () => boolean, ms = 5000): Promise<void> {
  const end = Date.now() + ms;
  while (!ready()) {
    if (Date.now() > end) throw new Error('Waited in vain.');
    await new Promise((resolve) => setTimeout(resolve, 1));
  }
}

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'erevos-tg-'));
  const fake = fakeTd();
  const tg = new Telegram(root, '', KEYS, '3.1.0', fake.td);
  return { root, tg, ...fake };
}

test('a client gets its parameters, then its proxy, before it connects; the key is the space’s', async () => {
  const { root, tg, sent, say } = setup();
  const key = Buffer.alloc(32, 7);
  const proxy = JSON.stringify({ '@type': 'addProxy', proxy: { server: '127.0.0.1', port: 9050 }, enable: true });
  tg.open(SLOT, key, 'el', proxy);
  assert.equal(sent[0].request['@type'], 'getOption');
  const id = sent[0].id;
  say({ '@type': 'updateAuthorizationState', authorization_state: { '@type': 'authorizationStateWaitTdlibParameters' }, '@client_id': id });
  // Its parameters, then its proxy, both asked.
  await until(() => sent.length >= 3);
  const params = sent[1].request;
  assert.equal(params['@type'], 'setTdlibParameters');
  assert.equal(params.database_directory, join(root, SLOT, 'db'));
  assert.equal(params.files_directory, join(root, SLOT, 'files'));
  assert.equal(params.database_encryption_key, key.toString('base64'));
  assert.equal(params.api_id, KEYS.apiId);
  assert.equal(params.system_language_code, 'el');
  assert.equal(params.device_model, 'ErevosGram');
  assert.equal(params.system_version, 'ErevosGram');
  assert.equal(sent[2].request['@type'], 'addProxy');
  rmSync(root, { recursive: true, force: true });
});

test('an answer goes to the request that asked; updates wait for the page, without the quiet ones', async () => {
  const { root, tg, sent, say } = setup();
  tg.open(SLOT, Buffer.alloc(32, 1), 'en', '');
  const id = sent[0].id;
  const answer = tg.send(SLOT, JSON.stringify({ '@type': 'getMe' }));
  const asked = sent[sent.length - 1].request;
  assert.equal(asked['@type'], 'getMe');
  say({ '@type': 'updateDiceEmojis', emojis: [], '@client_id': id });
  say({ '@type': 'updateNewMessage', message: { id: 1 }, '@client_id': id });
  say({ '@type': 'user', id: 5, '@extra': asked['@extra'], '@client_id': id });
  assert.deepEqual(JSON.parse(await answer), { '@type': 'user', id: 5 });
  const got = await tg.updatesAfter(0);
  assert.equal(got.batches.length, 1);
  assert.equal(got.batches[0].slot, SLOT);
  assert.deepEqual(got.batches[0].updates.map((u) => JSON.parse(u)['@type']), ['updateNewMessage']);
  // What the page took is not given again.
  say({ '@type': 'updateChatTitle', '@client_id': id });
  const more = await tg.updatesAfter(got.after);
  assert.deepEqual(more.batches[0].updates.map((u) => JSON.parse(u)['@type']), ['updateChatTitle']);
  // A slot that is not open answers so, never hangs.
  assert.equal(JSON.parse(await tg.send('ffffffffffffffff', '{"@type":"getMe"}')).message, 'Telegram is not open');
  rmSync(root, { recursive: true, force: true });
});

test('opened again while it closes, a client opens once it has; a closed one answers nothing more', async () => {
  const { root, tg, sent, say } = setup();
  tg.open(SLOT, Buffer.alloc(32, 1), 'en', '');
  const first = sent[0].id;
  tg.close(SLOT);
  assert.equal(sent[sent.length - 1].request['@type'], 'close');
  tg.open(SLOT, Buffer.alloc(32, 2), 'en', '');
  assert.equal(JSON.parse(await tg.send(SLOT, '{"@type":"getMe"}')).message, 'Telegram is not open');
  const before = sent.length;
  say({ '@type': 'updateAuthorizationState', authorization_state: { '@type': 'authorizationStateClosed' }, '@client_id': first });
  await until(() => sent.length > before);
  assert.equal(sent.length, before + 1);
  assert.notEqual(sent[before].id, first);
  assert.equal(sent[before].request['@type'], 'getOption');
  rmSync(root, { recursive: true, force: true });
});

test('a wiped slot leaves nothing on the computer, once its client has closed', async () => {
  const { root, tg, sent, say } = setup();
  tg.open(SLOT, Buffer.alloc(32, 1), 'en', '');
  mkdirSync(join(root, SLOT, 'db'), { recursive: true });
  writeFileSync(join(root, SLOT, 'db', 'td.binlog'), 'x');
  assert.deepEqual(tg.slots(), [SLOT]);
  tg.wipe(SLOT);
  assert.equal(sent[sent.length - 1].request['@type'], 'destroy');
  assert.ok(existsSync(join(root, SLOT)));
  say({ '@type': 'updateAuthorizationState', authorization_state: { '@type': 'authorizationStateClosed' }, '@client_id': sent[0].id });
  await until(() => !existsSync(join(root, SLOT)));
  assert.deepEqual(tg.slots(), []);
  rmSync(root, { recursive: true, force: true });
});

test('a sign-in goes into a backup and back, only where there is none and its client is closed', () => {
  const { root, tg } = setup();
  assert.equal(tg.signIn(SLOT), null);
  mkdirSync(join(root, SLOT, 'db'), { recursive: true });
  writeFileSync(join(root, SLOT, 'db', 'td.binlog'), 'kept');
  const kept = tg.signIn(SLOT);
  assert.equal(kept, Buffer.from('kept').toString('base64'));
  assert.equal(tg.putSignIn(SLOT, kept!), false);
  const other = 'b1b2c3d4e5f60718';
  mkdirSync(join(root, other, 'db'), { recursive: true });
  writeFileSync(join(root, other, 'db', 'chats.sqlite'), 'old');
  assert.equal(tg.putSignIn(other, kept!), true);
  assert.equal(readFileSync(join(root, other, 'db', 'td.binlog'), 'utf8'), 'kept');
  assert.ok(!existsSync(join(root, other, 'db', 'chats.sqlite')));
  rmSync(root, { recursive: true, force: true });
});

test('only a slot’s own files are shown to the page, and a slot is only hex', () => {
  const { root, tg } = setup();
  assert.ok(tg.holds(join(root, SLOT, 'files', 'photos', 'a.jpg')));
  assert.ok(!tg.holds(join(root, SLOT, '..', '..', 'secrets.json')));
  assert.ok(!tg.holds(join(root, 'not-a-slot', 'a.jpg')));
  assert.ok(!tg.holds(root));
  assert.ok(!tg.holds('/etc/passwd'));
  assert.throws(() => tg.dirOf('../x'));
  assert.throws(() => tg.dirOf('ABCDEF0123456789'));
  rmSync(root, { recursive: true, force: true });
});

test('without TDLib or the keys there is no Telegram, and the keys are never in the repository', () => {
  const app = mkdtempSync(join(tmpdir(), 'erevos-tg-app-'));
  assert.equal(findTelegram(app, app), null);
  writeFileSync(join(app, 'telegram-keys.json'), JSON.stringify(KEYS));
  assert.equal(findTelegram(app, app), null);
  mkdirSync(join(app, 'tdjson'));
  const name = process.platform === 'win32' ? 'tdjson.dll' : process.platform === 'darwin' ? 'libtdjson.dylib' : 'libtdjson.so';
  writeFileSync(join(app, 'tdjson', name), '');
  assert.deepEqual(findTelegram(app, app), { library: join(app, 'tdjson', name), keys: KEYS });
  writeFileSync(join(app, 'telegram-keys.json'), JSON.stringify({ apiId: 0, apiHash: 'x' }));
  assert.equal(findTelegram(app, app), null);
  rmSync(app, { recursive: true, force: true });
  const ignored = readFileSync(join(import.meta.dirname, '../../.gitignore'), 'utf8');
  assert.ok(ignored.includes('/desktop/telegram-keys.json'));
  assert.ok(ignored.includes('/desktop/tdjson/'));
});

test('the page cannot have TDLib read or write a file of the computer it should not', () => {
  const where = { slotDir: '/data/telegram/a1b2c3d4e5f60718', out: '/data/telegram-out', picked: new Set(['/home/me/holiday.mp4']) };
  const send = (file: string) => JSON.stringify({ '@type': 'sendMessage', chat_id: 1, input_message_content: { '@type': 'inputMessageDocument', document: { '@type': 'inputFileLocal', path: file } } });
  assert.equal(refusedRequest(send('/data/telegram-out/any-0102-photo.jpg'), where), '');
  assert.equal(refusedRequest(send('/home/me/holiday.mp4'), where), '');
  assert.equal(refusedRequest(send('/data/telegram/a1b2c3d4e5f60718/files/photos/1.jpg'), where), '');
  assert.ok(refusedRequest(send('/home/me/.ssh/id_ed25519'), where));
  assert.ok(refusedRequest(send('/data/telegram-out/../secrets.json'), where));
  assert.ok(refusedRequest(send('/data/telegram/b1b2c3d4e5f60718/db/td.binlog'), where));
  assert.ok(refusedRequest(JSON.stringify({ '@type': 'setLogStream', log_stream: { '@type': 'logStreamFile', path: '/home/me/x' } }), where));
  assert.ok(refusedRequest(JSON.stringify({ '@type': 'setTdlibParameters' }), where));
  assert.ok(refusedRequest(JSON.stringify({ '@type': 'testNetwork' }), where));
  assert.ok(refusedRequest(JSON.stringify({ '@type': 'sendMessage', x: [{ '@type': 'inputFileGenerated', original_path: '/etc/passwd' }] }), where));
  assert.ok(refusedRequest('not json', where));
  assert.equal(refusedRequest(JSON.stringify({ '@type': 'getChats', limit: 50 }), where), '');
});

test('a proxy that cannot be read is refused; what TDLib downloaded goes as its client closes; waiting requests are answered', async () => {
  const { root, tg, sent, say } = setup();
  assert.throws(() => tg.open(SLOT, Buffer.alloc(32, 1), 'en', '{not json'));
  assert.throws(() => tg.open(SLOT, Buffer.alloc(32, 1), 'en', JSON.stringify({ '@type': 'getMe' })));
  mkdirSync(join(root, SLOT, 'files', 'photos'), { recursive: true });
  writeFileSync(join(root, SLOT, 'files', 'photos', 'old.jpg'), 'x');
  tg.open(SLOT, Buffer.alloc(32, 1), 'en', '');
  // Nothing from before stays.
  assert.ok(!existsSync(join(root, SLOT, 'files')));
  mkdirSync(join(root, SLOT, 'files', 'photos'), { recursive: true });
  writeFileSync(join(root, SLOT, 'files', 'photos', 'new.jpg'), 'x');
  const waiting = tg.send(SLOT, '{"@type":"getMe"}');
  tg.close(SLOT);
  say({ '@type': 'updateAuthorizationState', authorization_state: { '@type': 'authorizationStateClosed' }, '@client_id': sent[0].id });
  assert.equal(JSON.parse(await waiting).message, 'Telegram is not open');
  assert.ok(!existsSync(join(root, SLOT, 'files')));
  rmSync(root, { recursive: true, force: true });
});

test('as Erevos+ quits it waits for TDLib to close, and each space’s downloads go; closed or not, none stay', async () => {
  const { root, tg, sent, say } = setup();
  const other = 'f0e1d2c3b4a59687';
  tg.open(SLOT, Buffer.alloc(32, 1), 'en', '');
  tg.open(other, Buffer.alloc(32, 2), 'en', '');
  for (const slot of [SLOT, other]) {
    mkdirSync(join(root, slot, 'files', 'photos'), { recursive: true });
    writeFileSync(join(root, slot, 'files', 'photos', 'a.jpg'), 'x');
  }
  assert.equal(tg.clients(), 2);
  tg.quit();
  const done = tg.whenClosed(1000);
  say({ '@type': 'updateAuthorizationState', authorization_state: { '@type': 'authorizationStateClosed' }, '@client_id': sent[0].id });
  // One closes, the other never says so: it is not waited for longer than asked.
  assert.equal(await tg.whenClosed(50), false);
  assert.ok(!existsSync(join(root, SLOT, 'files')));
  assert.ok(existsSync(join(root, other, 'files')));
  dropDownloads(root);
  assert.ok(!existsSync(join(root, other, 'files')));
  say({ '@type': 'updateAuthorizationState', authorization_state: { '@type': 'authorizationStateClosed' }, '@client_id': sent.find((s) => s.id !== sent[0].id)!.id });
  assert.equal(await done, true);
  assert.equal(tg.clients(), 0);
  rmSync(root, { recursive: true, force: true });
});

test('as Erevos+ starts, without TDLib, no space’s downloads stay, and its databases and other folders do', () => {
  const root = mkdtempSync(join(tmpdir(), 'erevos-tg-'));
  for (const slot of [SLOT, 'f0e1d2c3b4a59687']) {
    mkdirSync(join(root, slot, 'files', 'videos'), { recursive: true });
    writeFileSync(join(root, slot, 'files', 'videos', 'v.mp4'), 'x');
    mkdirSync(join(root, slot, 'db'), { recursive: true });
    writeFileSync(join(root, slot, 'db', 'td.binlog'), 'x');
  }
  mkdirSync(join(root, 'not-a-slot', 'files'), { recursive: true });
  dropDownloads(root);
  for (const slot of [SLOT, 'f0e1d2c3b4a59687']) {
    assert.ok(!existsSync(join(root, slot, 'files')));
    assert.ok(existsSync(join(root, slot, 'db', 'td.binlog')));
  }
  assert.ok(existsSync(join(root, 'not-a-slot', 'files')));
  // No folder at all: nothing to do, and no error.
  dropDownloads(join(root, 'none'));
  rmSync(root, { recursive: true, force: true });

  // The shell does it at every start, before the window and the page, and at every quit after
  // waiting for TDLib a while; the panic button quits at once (its folder is emptied whole).
  const main = readFileSync(join(import.meta.dirname, '../../desktop/main.js'), 'utf8');
  const start = main.search(/dropTelegramLeft\(\);\s*(?:dropEnginesLeft\(\);\s*)?app\.whenReady\(\)/);
  assert.ok(start > 0 && start > main.indexOf('requestSingleInstanceLock'), 'dropped at start, only by the one Erevos+ that runs');
  const left = main.slice(main.indexOf('function dropTelegramLeft'), main.indexOf('function dropTelegramLeft') + 400);
  assert.match(left, /dropDownloads\(dataPath\('telegram'\)\)/);
  assert.match(left, /clearTelegramOut\(Date\.now\(\), '', true\)/);
  const quit = main.slice(main.indexOf("app.on('before-quit'"), main.indexOf("app.on('will-quit'"));
  assert.match(quit, /event\.preventDefault\(\)/);
  assert.match(quit, /whenClosed\(TG_QUIT_WAIT\)\.then\(\(\) => \{\s*dropTelegramLeft\(\);\s*app\.quit\(\);/);
  assert.match(quit, /!wipedAll/);
  assert.ok((quit.match(/dropTelegramLeft\(\)/g) ?? []).length >= 2);
});

test('what the page writes to send is named by the slot of its space, so it goes as that space closes', () => {
  const web = readFileSync(join(import.meta.dirname, '../modules/erevos-telegram/index.web.ts'), 'utf8');
  assert.match(web, /ask\('out', \{ name, slot \}/);
  assert.match(web, /slot = outSlot\(\)/);
  const out = readFileSync(join(import.meta.dirname, '../lib/telegram-out.web.ts'), 'utf8');
  assert.match(out, /setTelegramOutSlot\(telegramSlotNow\)/);
  assert.equal((out.match(/telegramOutFile\(name, [a-z.]+, telegramSlotNow\(\)\)/g) ?? []).length, 2);
});
