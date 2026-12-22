// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// What Erevos+ has beside Erevos is in CREDITS.md and NOTICES.txt too (scripts/credits-networks.mjs):
// the engines of Messenger, Signal, Session and Telegram with what is inside them. They were left out
// of both up to 3.1.1, while CREDITS.md was said to name everything. So here: each of them is named,
// with a licence and its text; whatever a build script fetches is on the list; and a source that moves
// to another commit, or a library in a Gradle file, does not pass until the list says what it holds.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { copyFileSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { after, test } from 'node:test';

type Row = { id: string; name: string; version: string; license: string; link: string | null };
type Package = { name: string; version: string };
const { listedPackages, lockedPackages } = (await import('../../scripts/credits.mjs')) as {
  listedPackages: (text: string) => Map<string, Row>;
  lockedPackages: (root: string) => Record<string, Package[]>;
};

const REPO = join(import.meta.dirname, '..', '..');
const read = (file: string) => readFileSync(join(REPO, file), 'utf8');
const credits = read('CREDITS.md');
const notices = read('app/public/NOTICES.txt');
const rows = [...listedPackages(credits).values()];

test('each network of Erevos+ has its engine in CREDITS.md, by hand and in the list, and in NOTICES.txt', () => {
  const main = credits.slice(credits.indexOf('<!-- main:start -->'), credits.indexOf('<!-- main:end -->'));
  for (const name of ['mautrix-meta', 'presage', 'libsignal', 'libsession-util', 'TDLib', 'RingRTC', 'NTgCalls', 'SQLCipher']) assert.ok(main.includes(`[${name}](https://`), `Main parts: ${name}`);
  for (const [id, name, license] of [
    ['messenger', 'go.mau.fi/mautrix-meta', 'AGPL-3.0-or-later'],
    ['messenger', 'go.mau.fi/whatsmeow', 'MPL-2.0'],
    ['messenger', 'go.mau.fi/libsignal', 'GPL-3.0-only'],
    ['signal', 'presage', 'AGPL-3.0-only'],
    ['signal', 'libsignal-protocol', 'AGPL-3.0-only'],
    ['signal', 'libsignal-service', 'AGPL-3.0-only'],
    ['networks', 'TDLib', 'BSL-1.0'],
    ['networks', 'libsession-util', 'GPL-3.0-only'],
    ['android', 'org.sessionfoundation:libsession-util-android', 'GPL-3.0-only'],
    ['android', 'org.signal:ringrtc-android', 'AGPL-3.0-only'],
    ['android', 'io.github.pytgcalls:ntgcalls', 'LGPL-3.0-only'],
  ]) {
    const row = rows.find((r) => r.id === id && r.name === name);
    assert.equal(row?.license, license, `${name} in CREDITS.md`);
    assert.ok(notices.includes(`\n${name} ${row?.version}\n  Licence: ${license}\n`), `${name} in NOTICES.txt`);
  }
});

test('the crates of Signal that come from a repository say at which tag and commit', () => {
  const lock = read('messenger/signal/Cargo.lock');
  const libsignal = /libsignal\?tag=(v[\d.]+)#([0-9a-f]{8})/.exec(lock);
  assert.ok(libsignal);
  assert.equal(rows.find((r) => r.id === 'signal' && r.name === 'libsignal-protocol')?.version, `0.1.0+${libsignal[1]}.${libsignal[2]}`);
});

test('every package has a licence, and every one of the networks a text of it', () => {
  assert.deepEqual(rows.filter((r) => /see its source/.test(r.license)).map((r) => r.name), []);
  // From the first part only Erevos+ has to the texts themselves.
  const list = notices.slice(notices.indexOf('\nGo modules for Messenger ('), notices.indexOf('\nLicence texts\n'));
  const texts = [...list.matchAll(/^ {2}Text: (.*)$/gm)].map((m) => m[1]);
  assert.ok(texts.length > 500);
  assert.deepEqual(texts.filter((t) => !/\[\d+\]/.test(t) || /https?:|see its source/.test(t)), []);
  // The libraries with no lockfile and the call libraries have their makers' own words, whole.
  for (const words of ['Copyright (c) 2008, ZETETIC LLC', 'Copyright (c) 2025, ZETETIC LLC', 'The GIFLIB distribution is Copyright (c) 1997', '# Third-Party Notices', '# Acknowledgments']) assert.ok(notices.includes(words), words);
});

test('every repository a build script of the networks fetches is on the list', () => {
  const scripts = ['scripts/build-tdlib.sh', 'scripts/build-tdlib-desktop.sh', 'messenger/session-desktop/build.sh'];
  const walk = (dir: string): string[] => readdirSync(join(REPO, dir)).flatMap((name) => (name === 'node_modules' || name === 'vendor' || name === 'target' ? [] : statSync(join(REPO, dir, name)).isDirectory() ? walk(`${dir}/${name}`) : name.endsWith('.sh') ? [`${dir}/${name}`] : []));
  const all = [...readdirSync(join(REPO, 'scripts')).filter((f) => /^build-.*\.sh$/.test(f)).map((f) => `scripts/${f}`), ...walk('messenger')];
  for (const s of scripts) assert.ok(all.includes(s), s);
  const links = new Set(rows.map((r) => r.link?.toLowerCase()));
  for (const file of all) {
    for (const [, repo] of read(file).matchAll(/https:\/\/(?:www\.)?((?:github|gitlab)\.com\/[\w.-]+\/[\w.-]+)/g)) {
      assert.ok(links.has(`https://${repo.replace(/\.git$/, '').toLowerCase()}`), `${file} fetches ${repo}, which CREDITS.md does not list: scripts/credits-networks.mjs`);
    }
  }
});

test("every library a Gradle file of the app's modules names is on the list, whatever it is declared with", () => {
  const listed = new Set(rows.filter((r) => r.id === 'android').map((r) => r.name));
  const modules = readdirSync(join(REPO, 'app/modules'));
  let seen = 0;
  for (const name of modules) {
    let text: string;
    try {
      text = read(`app/modules/${name}/android/build.gradle`);
    } catch {
      continue; // no Android part
    }
    for (const line of text.split('\n')) {
      const m = /^\s*(?!\/\/|\*).*['"]([a-z][\w.-]*\.[\w.-]+:[\w.-]+):[^'"]+['"]/.exec(line);
      if (!m || /classpath|[tT]estImplementation/.test(line)) continue;
      seen++;
      assert.ok(listed.has(m[1]), `${name}: ${m[1]}`);
    }
  }
  assert.ok(seen > 20);
});

// The files the list is read from, in a folder of their own, to change one at a time.
const dir = mkdtempSync(join(tmpdir(), 'erevos-networks-'));
after(() => rmSync(dir, { recursive: true, force: true }));
const FILES = [
  'app/package-lock.json', 'desktop/package-lock.json', 'Cargo.lock', 'transports/go.mod', 'messenger/go.mod', 'messenger/signal/Cargo.lock',
  'messenger/signal/vendor/libsqlite3-sys/sqlcipher/sqlite3.h', 'messenger/session-desktop/build.sh', 'scripts/build-tdlib.sh', 'scripts/build-tdlib-desktop.sh',
  '.github/workflows/erevosgram.yml', 'app/modules/erevos-messenger/android/build.gradle', 'app/modules/erevos-telegram/android/build.gradle',
];
for (const file of FILES) {
  mkdirSync(join(dir, dirname(file)), { recursive: true });
  copyFileSync(join(REPO, file), join(dir, file));
}
/** What the scripts say with `file` changed, and the file put back after. */
function changed(file: string, from: string | RegExp, to: string): () => Record<string, Package[]> {
  const before = readFileSync(join(dir, file), 'utf8');
  const text = before.replace(from, () => to);
  assert.notEqual(text, before, `${file} holds ${from}`);
  return () => {
    writeFileSync(join(dir, file), text);
    try {
      return lockedPackages(dir);
    } finally {
      writeFileSync(join(dir, file), before);
    }
  };
}

test('a source without a lockfile that moves is refused until its parts are read again', () => {
  assert.ok(lockedPackages(dir).networks.length > 20);
  const other = '0123456789abcdef0123456789abcdef01234567';
  assert.throws(changed('scripts/build-tdlib.sh', /[0-9a-f]{40}/, other), new RegExp(`TDLib is now ${other}`));
  assert.throws(changed('scripts/build-tdlib.sh', /OPENSSL_VERSION=\S+/, 'OPENSSL_VERSION="3.5.99"'), /OpenSSL on Android is now 3\.5\.99/);
  assert.throws(changed('scripts/build-tdlib-desktop.sh', /OPENSSL_VERSION=\S+/, 'OPENSSL_VERSION=3.5.99'), /OpenSSL on a Mac is now 3\.5\.99/);
  assert.throws(changed('messenger/session-desktop/build.sh', /[0-9a-f]{40}/, other), /Session's library on a computer is now/);
  assert.throws(changed('messenger/signal/vendor/libsqlite3-sys/sqlcipher/sqlite3.h', /3\.54\.1/, '3.99.0'), /SQLCipher is now 3\.99\.0/);
  assert.throws(changed('messenger/go.mod', /toolchain go\S+/, 'toolchain go1.99.0'), /Go is now 1\.99\.0/);
  assert.throws(changed('.github/workflows/erevosgram.yml', /(?<= {2}tdjson:[\s\S]*?- os: )ubuntu-22\.04/, 'ubuntu-26.04'), /Ubuntu TDLib is built on for Linux is now ubuntu-26\.04/);
  // The call libraries: the texts kept here are of one version.
  assert.throws(changed('app/modules/erevos-messenger/android/build.gradle', /ringrtcVersion = '[^']+'/, "ringrtcVersion = '9.9.9'"), /RingRTC is now 9\.9\.9/);
  assert.throws(changed('app/modules/erevos-telegram/android/build.gradle', /ntgcallsVersion = '[^']+'/, "ntgcallsVersion = '9.9.9'"), /NTgCalls is now 9\.9\.9/);
});

test('a library declared under a condition, or with its version in a variable, is read, and a version that cannot be is refused', () => {
  const gradle = 'app/modules/erevos-telegram/android/build.gradle';
  const line = "dependencies {\n  if (telegram) sound 'com.example:one:1.2'\n  implementation(\"com.example:two:${twoVersion}@aar\")\n  testImplementation 'com.example:tests:1'\n";
  const found = changed(gradle, 'dependencies {\n', `def twoVersion = '3.4'\n${line}`)().android;
  const version = (name: string) => found.find((p) => p.name === name)?.version;
  assert.deepEqual([version('com.example:one'), version('com.example:two'), version('com.example:tests')], ['1.2', '3.4', undefined]);
  assert.throws(changed(gradle, 'dependencies {\n', line), /com\.example:two is in twoVersion/);
});

test('a module that go.mod replaces is listed as the one that is built', () => {
  const names = lockedPackages(REPO).messenger.map((m) => m.name);
  assert.ok(names.includes('github.com/beeper/req/v3') && !names.includes('github.com/imroc/req/v3'));
});

test('without the networks, as in Erevos, their parts are empty and nothing is refused', () => {
  const bare = mkdtempSync(join(tmpdir(), 'erevos-bare-'));
  after(() => rmSync(bare, { recursive: true, force: true }));
  for (const file of FILES.slice(0, 4)) {
    mkdirSync(join(bare, dirname(file)), { recursive: true });
    copyFileSync(join(REPO, file), join(bare, file));
  }
  const { messenger, signal, networks } = lockedPackages(bare);
  assert.deepEqual([messenger, signal, networks], [[], [], []]);
});
