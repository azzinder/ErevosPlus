// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Signal and Messenger in Erevos+ on a computer (desktop/engines.js), with engines of the checks'
// own: keys go as whole numbers, never rounded, as the phone's module gives them; Signal's database
// key is made once, kept sealed, never made anew over a kept one, and never the page's to give; the
// page has an engine read or write no file of the computer but the shell's own folders, and is shown
// only the engines' media; events wait for the page; a sign-in page answers only with a full
// sign-in or Signal's captcha; and the app shows Signal and Messenger only where the build has them.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { test } from 'node:test';

type Done = (error: unknown, text: string | null) => void;
type EnginesType = {
  started: boolean;
  keyFor(file: string): Buffer | null;
  open(): void;
  quit(): void;
  services(): string[];
  call(service: string, op: string, args: string): Promise<string>;
  eventsAfter(after: number): Promise<{ after: number; events: { service: string; json: string }[] }>;
  holds(file: string): boolean;
};
const require = createRequire(import.meta.url);
const { Engines, FILE_ARGS, numbered, plainKeys, refusedArgs, sealPlainKeys } = require('../../desktop/engines.js') as {
  FILE_ARGS: Set<string>;
  Engines: new (root: string, engines: Record<string, unknown>, keyring: { seal(b: Buffer): Buffer; open(b: Buffer): Buffer }) => EnginesType;
  numbered: (args: string, service?: string, op?: string) => string;
  refusedArgs: (args: string, root: string) => string;
  plainKeys: (root: string) => { name: string; file: string }[];
  sealPlainKeys: (root: string, keyring: { seal(b: Buffer, name?: string): Buffer; open(b: Buffer, name?: string): Buffer }) => string[];
};
const sealed = require('../../desktop/sealed.js') as {
  CHUNK: number;
  seal(key: Buffer, plain: Buffer): Buffer;
  openWhole(key: Buffer, sealed: Buffer): Buffer | null;
  plainSize(size: number): number;
  openSealed(file: string, key: Buffer): { size: number; read(start: number, end: number): AsyncGenerator<Buffer>; close(): void } | null;
};
const { cookieJar, captchaOf, stillAsks } = require('../../desktop/sign-in.js') as {
  cookieJar: (cookies: { name: string; value: string }[]) => Record<string, string> | null;
  captchaOf: (url: string) => string | null;
  stillAsks: (url: string) => boolean;
};

/** An engine that keeps what it is sent, answers `answer`, and says what the check gives it. */
function fakeEngine(answer: (op: string, args: string) => string = () => '{"ok":true}') {
  const sent: { op: string; args: string }[] = [];
  const said: string[] = [];
  let waiting: Done | null = null;
  const engine = {
    init: (dir: string, key: string) => sent.push({ op: 'init', args: dir }, { op: 'key', args: key }),
    call: { async: (op: string, args: string, done: Done) => setImmediate(() => (sent.push({ op, args }), done(null, answer(op, args)))) },
    next: {
      async: (_ms: number, done: Done) => {
        const text = said.shift();
        if (text !== undefined) setImmediate(() => done(null, text));
        else waiting = done;
      },
    },
  };
  const say = (json: string) => {
    if (waiting) {
      const w = waiting;
      waiting = null;
      setImmediate(() => w(null, json));
    } else said.push(json);
  };
  return { engine, sent, say };
}

const ring = {
  seal: (b: Buffer) => Buffer.concat([Buffer.from('T1:'), Buffer.from(b).reverse()]),
  open: (b: Buffer) => {
    if (b.subarray(0, 3).toString() !== 'T1:') throw new Error('not sealed here');
    return Buffer.from(b.subarray(3)).reverse();
  },
};

function setup() {
  const root = mkdtempSync(join(tmpdir(), 'erevos-engines-'));
  const signal = fakeEngine((op) => (op === 'open' ? '{"ok":{"registered":true}}' : '{"ok":true}'));
  const messenger = fakeEngine();
  const en = new Engines(root, { signal: signal.engine, messenger: messenger.engine }, ring);
  return { root, en, signal, messenger };
}

test('keys go to the engines as whole numbers, written as they came, never rounded', () => {
  const big = '-4611686018427387903';
  const out = JSON.parse(numbered(JSON.stringify({ thread: big, to: ['9007199254740993', 'x'], text: '12' }))) as Record<string, unknown>;
  assert.equal(numbered(JSON.stringify({ thread: big })), `{"thread":${big}}`);
  assert.equal(numbered(JSON.stringify({ to: ['9007199254740993'] })), '{"to":[9007199254740993]}');
  assert.equal(out.text, '12');
  assert.deepEqual((out.to as unknown[])[1], 'x');
  // As the phone's module: Messenger's startChat takes the person as a number, Signal reads `id` as text.
  assert.equal(numbered('{"id":"100012345678901234"}', 'messenger', 'startChat'), '{"id":100012345678901234}');
  assert.equal(numbered('{"id":"100012345678901234"}', 'messenger', 'send'), '{"id":"100012345678901234"}');
  assert.equal(numbered('{"id":-5}', 'signal', 'send'), '{"id":"-5"}');
  assert.throws(() => numbered('[1]'));
});

test('Signal’s key is made once, kept sealed, opened by the shell, never made anew nor given by the page', async () => {
  const { root, en, signal } = setup();
  assert.match(await en.call('signal', 'open', '{}'), /not open/);
  en.open();
  const first = JSON.parse(await en.call('signal', 'open', '{"key":"from-the-page"}')) as { ok: { registered: boolean; error: string } };
  assert.deepEqual(first, { ok: { registered: true, error: '' } });
  const key = (JSON.parse(signal.sent.find((s) => s.op === 'open')!.args) as { key: string }).key;
  assert.match(key, /^[0-9a-f]{64}$/);
  const kept = readFileSync(join(root, 'signal', 'db.key'));
  assert.ok(!kept.toString('latin1').includes(key), 'kept sealed, not as it is');
  await en.call('signal', 'open', '{}');
  assert.equal((JSON.parse(signal.sent.filter((s) => s.op === 'open')[1].args) as { key: string }).key, key);
  // A key the keyring cannot open: said, and the kept one is never replaced.
  writeFileSync(join(root, 'signal', 'db.key'), 'something else');
  const refused = JSON.parse(await en.call('signal', 'open', '{}')) as { ok: { registered: boolean; error: string } };
  assert.equal(refused.ok.registered, false);
  assert.match(refused.ok.error, /does not open/);
  assert.equal(readFileSync(join(root, 'signal', 'db.key'), 'utf8'), 'something else');
  en.quit();
  rmSync(root, { recursive: true, force: true });
});

test('keys kept as they are by a start with --plain-secrets are sealed once there is a keyring, each by itself, and stay the same keys', async () => {
  const root = mkdtempSync(join(tmpdir(), 'erevos-engines-'));
  // main.js's own two ways: as it is («P1:»), and with the keyring («E1:», here the checks' own).
  const asIs = { seal: (b: Buffer) => Buffer.concat([Buffer.from('P1:'), b]), open: (b: Buffer) => Buffer.from(b.subarray(3)) };
  const opened: string[] = [];
  const keyring = {
    seal: (b: Buffer, _name?: string) => Buffer.concat([Buffer.from('E1:'), Buffer.from(b).reverse()]),
    open: (b: Buffer, name = '') => (opened.push(name), b.subarray(0, 3).toString() === 'P1:' ? Buffer.from(b.subarray(3)) : Buffer.from(b.subarray(3)).reverse()),
  };
  const start = async (ring: typeof keyring | typeof asIs) => {
    const [signal, messenger, session] = [fakeEngine((op) => (op === 'open' ? '{"ok":{"registered":true}}' : '{"ok":true}')), fakeEngine(), fakeEngine()];
    const en = new Engines(root, { signal: signal.engine, messenger: messenger.engine, session: session.engine }, ring);
    en.open();
    await en.call('signal', 'open', '{}');
    en.quit();
    const given = [signal, messenger, session].map((e) => e.sent.find((s) => s.op === 'key')!.args);
    return [...given, (JSON.parse(signal.sent.find((s) => s.op === 'open')!.args) as { key: string }).key];
  };
  const files = ['signal/store.key', 'signal/db.key', 'messenger/store.key', 'session/store.key'].map((f) => join(root, f));
  const tags = () => files.map((f) => readFileSync(f).subarray(0, 3).toString());
  try {
    assert.deepEqual(plainKeys(join(root, 'none')), []);
    const keys = await start(asIs);
    assert.deepEqual(tags(), ['P1:', 'P1:', 'P1:', 'P1:']);
    assert.deepEqual(plainKeys(root).map((k) => k.file).sort(), [...files].sort());
    // A keyring that gives something else back, or fails, or seals nothing: said, and every key as it was.
    const before = files.map((f) => readFileSync(f));
    const bad = [
      { ...keyring, open: (b: Buffer) => (b.subarray(0, 3).toString() === 'P1:' ? Buffer.from(b.subarray(3)) : Buffer.from('other')) },
      { ...keyring, seal: (): Buffer => { throw new Error('locked'); } },
      { ...keyring, seal: asIs.seal },
    ];
    for (const ring of bad) {
      assert.equal(sealPlainKeys(root, ring).length, 4);
      assert.deepEqual(files.map((f) => readFileSync(f)), before);
    }
    // One that fails at one key alone: the others are sealed, and that one opens as before.
    const once = { ...keyring, seal: (b: Buffer, name = '') => { if (name.endsWith('messenger/store.key')) throw new Error('locked'); return keyring.seal(b); } };
    assert.match(sealPlainKeys(root, once).join(), /^engine-key:messenger\/store\.key: locked$/);
    assert.deepEqual(tags(), ['E1:', 'E1:', 'P1:', 'E1:']);
    assert.deepEqual(await start(keyring), keys);
    opened.length = 0;
    assert.deepEqual(sealPlainKeys(root, keyring), []);
    assert.deepEqual(tags(), ['E1:', 'E1:', 'E1:', 'E1:']);
    assert.deepEqual(new Set(opened), new Set(['engine-key:messenger/store.key']));
    assert.ok(files.every((f) => !keys.some((key) => readFileSync(f).toString('latin1').includes(key))), 'none there as it is');
    assert.ok(files.every((f) => !existsSync(`${f}.new`)));
    assert.deepEqual(await start(keyring), keys);
    assert.deepEqual(plainKeys(root), []);
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
  // As it starts: only the app that is installed, only with a keyring, before the window opens.
  const main = readFileSync(join(import.meta.dirname, '../../desktop/main.js'), 'utf8');
  assert.match(main, /if \(!PORTABLE\) sealKeptEngineKeys\(\);\n    if \(!PORTABLE\) await sealKeptPlain\(\);\n    createWindow\(\);/);
  assert.match(main, /if \(!EDITION\.PLUS \|\| plainKeys\(root\)\.length === 0 \|\| secretStore\(\) !== 'encrypted'\) return;/);
});

test('an engine reads or writes no file of the computer but the shell’s own folders; the page is shown only their media', async () => {
  const { root, en, messenger } = setup();
  en.open();
  assert.equal(refusedArgs(JSON.stringify({ path: join(root, 'out', 'a.jpg') }), root), '');
  assert.equal(refusedArgs(JSON.stringify({ path: join(root, 'cache', 'msg-1') }), root), '');
  for (const path of ['/etc/passwd', join(root, 'signal', 'db.key'), join(root, 'out', '..', 'signal', 'signal.db'), join(root, 'out', 'deeper', 'x')]) {
    assert.notEqual(refusedArgs(JSON.stringify({ path }), root), '', path);
  }
  assert.notEqual(refusedArgs(JSON.stringify({ path: 5 }), root), '');
  // The thumbnail is read from the disk too; at any depth; an empty one names none.
  assert.notEqual(refusedArgs(JSON.stringify({ path: join(root, 'out', 'a.jpg'), thumb: '/home/someone/.ssh/id_ed25519' }), root), '');
  assert.notEqual(refusedArgs(JSON.stringify({ media: [{ path: '/etc/shadow' }] }), root), '');
  assert.notEqual(refusedArgs(JSON.stringify({ a: { b: { thumb: '/etc/shadow' } } }), root), '');
  assert.equal(refusedArgs(JSON.stringify({ path: join(root, 'out', 'a.jpg'), thumb: '' }), root), '');
  const before = messenger.sent.length;
  assert.match(await en.call('messenger', 'sendMedia', JSON.stringify({ thread: '1', path: '/home/someone/.ssh/id_ed25519', mime: 'image/jpeg' })), /not where/);
  assert.equal(messenger.sent.length, before, 'never reached the engine');
  assert.match(await en.call('session', 'start', '{}'), /not in this app/);
  assert.ok(en.holds(join(root, 'signal', 'media', 'a.jpg')));
  assert.ok(en.holds(join(root, 'signal', 'kept', 'media', 'b.jpg')));
  assert.ok(en.holds(join(root, 'messenger', 'media', 'c.mp4')));
  assert.ok(en.holds(join(root, 'cache', 'msg-1')));
  for (const file of [join(root, 'signal', 'db.key'), join(root, 'signal', 'signal.db'), join(root, 'messenger', 'cookies.json'), join(root, 'messenger', 'e2ee.db'), join(root, 'signal', 'media'), join(root, 'signal', 'media', '..', 'settings.json'), '/etc/passwd']) {
    assert.ok(!en.holds(file), file);
  }
  en.quit();
  rmSync(root, { recursive: true, force: true });
});

test('each engine starts once in its own folder; its events wait for the page, named by the engine', async () => {
  const { root, en, signal, messenger } = setup();
  en.open();
  en.open();
  assert.equal(signal.sent.filter((s) => s.op === 'init').length, 1);
  assert.equal(messenger.sent[0].args, join(root, 'messenger'));
  assert.ok(existsSync(join(root, 'signal')));
  const waiting = en.eventsAfter(0);
  messenger.say('{"type":"message"}');
  const first = await waiting;
  assert.deepEqual(first.events, [{ service: 'messenger', json: '{"type":"message"}' }]);
  signal.say('{"type":"status"}');
  await new Promise((resolve) => setTimeout(resolve, 10));
  const next = await en.eventsAfter(first.after);
  assert.deepEqual(next.events, [{ service: 'signal', json: '{"type":"status"}' }]);
  en.quit();
  rmSync(root, { recursive: true, force: true });
});

test('Messenger’s sign-in is not taken while Meta still asks something (#266)', () => {
  for (const path of ['/checkpoint/1501092823525282/', '/two_factor/remember_browser/?next=x', '/two_step_verification/two_factor/', '/auth_platform/codesubmit/', '/privacy/consent/gdp/', '/consent/'])
    assert.equal(stillAsks(`https://www.facebook.com${path}`), true, path);
  for (const path of ['/', '/?sk=welcome', '/home.php', '/messages/t/1', '/consentual', '/?next=/checkpoint/']) assert.equal(stillAsks(`https://www.facebook.com${path}`), false, path);
  assert.equal(stillAsks(''), false);
  // The phone's page has the same list, and looks at it before the cookies.
  const list = (text: string) => /ASKS = (?:listOf\(|\[)([^)\]]*)/.exec(text)?.[1].replaceAll('"', "'");
  const phone = readFileSync(join(import.meta.dirname, '../modules/erevos-messenger/android/src/full/java/expo/modules/erevosmessenger/WebSignInActivity.kt'), 'utf8');
  const computer = readFileSync(join(import.meta.dirname, '../../desktop/sign-in.js'), 'utf8');
  assert.ok(list(phone));
  assert.equal(list(phone), list(computer));
  assert.match(phone, /if \(answered \|\| stillAsks\(url\)\) return\n\s*val raw = CookieManager/);
  // And it goes by the engine's browser in all it says of itself, as the case does.
  assert.match(phone, /DesktopChrome\.wear\(web, /);
});

test('a sign-in page answers only with a whole sign-in, or Signal’s captcha', () => {
  assert.equal(cookieJar([{ name: 'c_user', value: '1' }, { name: 'xs', value: '2' }]), null);
  assert.deepEqual(cookieJar([{ name: 'c_user', value: '1' }, { name: 'xs', value: '2' }, { name: 'datr', value: '3' }, { name: 'fr', value: '4' }]), { c_user: '1', xs: '2', datr: '3', fr: '4' });
  assert.equal(captchaOf('signalcaptcha://signal-hcaptcha.abc'), 'signal-hcaptcha.abc');
  assert.equal(captchaOf('https://signalcaptchas.org/'), null);
  const page = readFileSync(join(import.meta.dirname, '../../desktop/sign-in.js'), 'utf8');
  // A session in memory only, asked for nothing, emptied as it closes.
  assert.match(page, /fromPartition\(`erevos-sign-in-\$\{/);
  assert.doesNotMatch(page, /fromPartition\(`persist:/);
  assert.match(page, /setPermissionRequestHandler\(\(_contents, _permission, callback\) => callback\(false\)\)/);
  assert.match(page, /clearStorageData\(\)/);
  // Nor does it fetch a spell-check dictionary from Google: each session has its own checker, and the
  // app's (desktop-permissions.check.ts) says nothing for this one. The only other session there is.
  const made = page.indexOf('session.fromPartition(');
  const none = page.indexOf('ses.setSpellCheckerLanguages([])');
  assert.ok(made > 0 && none > made && none < page.indexOf('new BrowserWindow('));
  const shell = join(import.meta.dirname, '../../desktop');
  const own = readdirSync(shell, { recursive: true, encoding: 'utf8' })
    .filter((name) => name.endsWith('.js') && !/(^|[\\/])(node_modules|dist|app)[\\/]/.test(name))
    .filter((name) => /session\.from(Partition|Path)\(|partition:|webviewTag: true|<webview/.test(readFileSync(join(shell, name), 'utf8')));
  assert.deepEqual(own, ['sign-in.js']);
});

test('the app shows Signal and Messenger on a computer only where the build has their engines, and their files through the shell', () => {
  const modules = readFileSync(join(import.meta.dirname, '../lib/modules.ts'), 'utf8');
  assert.match(modules, /os === 'web' && shell === 'electron' && messengerBuild\(m\)/);
  const web = readFileSync(join(import.meta.dirname, '../modules/erevos-messenger/index.web.ts'), 'utf8');
  assert.match(web, /SHELL === 'electron'\s*\? String\(process\.env\.EXPO_PUBLIC_ENGINES/);
  assert.match(web, /s === 'signal' \|\| s === 'messenger'/);
  assert.match(web, /SignalVideoView: [^=]+= null/);
  const chat = readFileSync(join(import.meta.dirname, '../components/msg-chat.tsx'), 'utf8');
  assert.doesNotMatch(chat, /expo-file-system/);
  assert.match(chat, /from '\.\.\/lib\/msg-files'/);
  const main = readFileSync(join(import.meta.dirname, '../../desktop/main.js'), 'utf8');
  assert.match(main, /if \(url\.pathname === '\/__engines'\) return enginesRequest\(request, url\);/);
  // The engines' files are shown only by their random token's address, and only the engines' media.
  assert.match(main, /if \(!en \|\| url\.pathname !== `\/__msgfile\/\$\{MSG_FILES\}`\) return new Response\('', \{ status: 404 \}\);\s*const wanted = path\.resolve\(url\.searchParams\.get\('p'\) \?\? ''\);\s*if \(!en\.holds\(wanted\)\)/);
});

test('every file an engine reads or writes for the page is one the shell checks (read from the engines’ own sources)', () => {
  const read = (file: string) => readFileSync(join(import.meta.dirname, '../../messenger', file), 'utf8');
  const fields = new Set<string>();
  // Signal (Rust): tokio::fs::read(&a.thumb), std::fs::write(&a.x, …) …
  for (const m of read('signal/src/engine.rs').matchAll(/fs::(?:read|read_to_string|write|copy|File::open|File::create)\(&?a\.(\w+)/g)) fields.add(m[1]);
  // Messenger (Go): os.ReadFile(a.Thumb), os.WriteFile(a.Path, …), e.fetch(a.URL, a.Path) …
  for (const file of ['core/actions.go', 'core/engine.go']) {
    const text = read(file);
    for (const m of text.matchAll(/os\.(?:ReadFile|WriteFile|Open|OpenFile|Create)\(a\.(\w+)/g)) fields.add(m[1].toLowerCase());
    for (const m of text.matchAll(/e\.fetch\(a\.\w+, a\.(\w+)\)/g)) fields.add(m[1].toLowerCase());
  }
  assert.ok(fields.has('path') && fields.has('thumb'), [...fields].join(','));
  for (const field of fields) assert.ok(FILE_ARGS.has(field), `${field} is read or written by an engine, and not checked by the shell`);
});

test('what was written for the engines or fetched by them goes at every start and quit; the sign-in window says where it is', () => {
  const main = readFileSync(join(import.meta.dirname, '../../desktop/main.js'), 'utf8');
  assert.match(main, /dropTelegramLeft\(\);\s*dropEnginesLeft\(\);\s*app\.whenReady\(\)/);
  const quit = main.slice(main.indexOf("app.on('before-quit'"), main.indexOf("app.on('will-quit'"));
  assert.match(quit, /dropEnginesLeft\(\)/);
  const left = main.slice(main.indexOf('function dropEnginesLeft'), main.indexOf('function clearEnginesOut'));
  assert.match(left, /clearEnginesOut\(Date\.now\(\), true\)/);
  assert.match(left, /rmSync\(dataPath\('engines', 'cache'\)/);
  const page = readFileSync(join(import.meta.dirname, '../../desktop/sign-in.js'), 'utf8');
  assert.match(page, /win\.setTitle\(new URL\(url\)\.host/);
  assert.match(page, /page-title-updated', \(event\) => event\.preventDefault\(\)/);
  assert.match(page, /will-download', \(event\) => event\.preventDefault\(\)/);
});

test('the engines keep their files encrypted with keys of their own, made once and sealed; the shell opens them a piece at a time', async () => {
  const { root, en, signal, messenger } = setup();
  en.open();
  const keyOf = (e: typeof signal) => e.sent.find((s) => s.op === 'key')!.args;
  assert.match(keyOf(signal), /^[0-9a-f]{64}$/);
  assert.notEqual(keyOf(signal), keyOf(messenger));
  for (const service of ['signal', 'messenger']) {
    const kept = readFileSync(join(root, service, 'store.key'));
    assert.ok(!kept.toString('latin1').includes(service === 'signal' ? keyOf(signal) : keyOf(messenger)), 'kept sealed');
  }
  en.quit();
  // Started again: the same keys, never new ones.
  const again = new Engines(root, { signal: fakeEngine().engine, messenger: fakeEngine().engine }, ring);
  const s2 = fakeEngine();
  const m2 = fakeEngine();
  const third = new Engines(root, { signal: s2.engine, messenger: m2.engine }, ring);
  third.open();
  assert.equal(keyOf(s2), keyOf(signal));
  assert.equal(keyOf(m2), keyOf(messenger));
  // A key the keyring cannot open: nothing starts, and the kept one stays.
  writeFileSync(join(root, 'messenger', 'store.key'), 'something else');
  assert.throws(() => again.open(), /does not open/);
  assert.equal(readFileSync(join(root, 'messenger', 'store.key'), 'utf8'), 'something else');
  // Which key opens which file: an engine's own; the cache Messenger's (its fetch); none for out.
  assert.equal(third.keyFor(join(root, 'signal', 'media', 'a.jpg'))?.toString('hex'), keyOf(signal));
  assert.equal(third.keyFor(join(root, 'cache', 'msg-1'))?.toString('hex'), keyOf(messenger));
  assert.equal(third.keyFor(join(root, 'out', 'a.jpg')), null);
  third.quit();

  // The format, as the engines write it (messenger/core/sealed.go, messenger/signal/src/sealed.rs
  // open this same file in their own tests).
  const seven = Buffer.alloc(32, 7);
  assert.equal(sealed.openWhole(seven, Buffer.from('4556463158db8e8175f97c75e3befe63f492c67cb48966da3a7771e43c78c8', 'hex'))?.toString(), 'a\nb');
  const key = Buffer.alloc(32, 9);
  for (const size of [0, 1, sealed.CHUNK - 1, sealed.CHUNK, sealed.CHUNK + 1, 3 * sealed.CHUNK + 7]) {
    const plain = Buffer.alloc(size);
    for (let i = 0; i < size; i++) plain[i] = (i * 7 + 3) & 255;
    const box = sealed.seal(key, plain);
    assert.equal(sealed.plainSize(box.length), size);
    assert.deepEqual(sealed.openWhole(key, box), plain);
    assert.equal(sealed.openWhole(key, box.subarray(0, box.length - 1)), null, `${size} cut`);
    assert.equal(sealed.openWhole(key, Buffer.concat([box, Buffer.alloc(16)])), null, `${size} longer`);
    assert.equal(sealed.openWhole(Buffer.alloc(32), box), null, `${size} another key`);
    if (size > 16) assert.ok(!box.includes(plain.subarray(0, 16)), 'not there as it is');
    // A piece of it, as a <video> asks.
    const file = join(root, `f-${size}`);
    writeFileSync(file, box);
    const open = sealed.openSealed(file, key)!;
    assert.equal(open.size, size);
    if (size > 0) {
      const start = Math.floor(size / 3);
      const end = Math.min(size - 1, start + sealed.CHUNK + 5);
      const parts: Buffer[] = [];
      for await (const piece of open.read(start, end)) parts.push(piece);
      assert.deepEqual(Buffer.concat(parts), plain.subarray(start, end + 1));
    } else open.close();
    // Cut short or made longer, it is not shown at all.
    writeFileSync(file, box.subarray(0, box.length - 1));
    assert.ok(((): boolean => {
      try {
        return sealed.openSealed(file, key) === null;
      } catch {
        return true;
      }
    })(), `${size} cut, shown`);
  }
  writeFileSync(join(root, 'plain.jpg'), 'not sealed');
  assert.equal(sealed.openSealed(join(root, 'plain.jpg'), key), null);

  // The shell shows an engine's file only opened by its key, never as it lies.
  const main = readFileSync(join(import.meta.dirname, '../../desktop/main.js'), 'utf8');
  const shown = main.slice(main.indexOf('function engineFile'), main.indexOf('/** A file of Telegram'));
  assert.match(shown, /const key = en\.keyFor\(wanted\);\s*\/\/[^\n]*\n\s*if \(!key\) return fileByRange\(request, wanted\);/);
  assert.match(shown, /sealed = openSealed\(wanted, key\)/);
  assert.match(shown, /if \(!sealed\) return new Response\('', \{ status: 404 \}\);/);
  rmSync(root, { recursive: true, force: true });
});
