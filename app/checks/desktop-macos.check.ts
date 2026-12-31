// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+ on a Mac (.github/workflows/erevosplus-macos.yml): one disk image for Apple silicon and
// Intel, with Telegram, Signal, Messenger and Session as on Linux and Windows, in the release
// erevosgram.yml publishes, by the name Check for updates takes.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync, statSync } from 'node:fs';
import { test } from 'node:test';

import { packageFile } from '../lib/updates';

const read = (name: string) => readFileSync(new URL(`../../${name}`, import.meta.url), 'utf8');
const MAC = read('.github/workflows/erevosplus-macos.yml');
const RELEASE = read('.github/workflows/erevosgram.yml');

test('erevosgram.yml builds Erevos+ for macOS with desktop on, and publishes it only once it is made', () => {
  assert.match(RELEASE, /\n {2}desktop-macos:\n {4}if: \$\{\{ inputs\.desktop && inputs\.macos && !inputs\.bridge \}\}\n {4}uses: \.\/\.github\/workflows\/erevosplus-macos\.yml\n/);
  assert.match(RELEASE, /\n {4}needs: \[[^\]]*\bdesktop-macos\]\n/);
  assert.match(RELEASE, /needs\.desktop-macos\.result == 'success'/);
  // Only Telegram's two secrets go to it, which it declares, not every one of the caller's.
  assert.match(RELEASE, /\n {4}uses: \.\/\.github\/workflows\/erevosplus-macos\.yml\n {4}with:\n {6}version: \$\{\{ inputs\.version \}\}\n {6}build: \$\{\{ inputs\.build \}\}\n {4}secrets:\n {6}EREVOS_TG_API_ID: \$\{\{ secrets\.EREVOS_TG_API_ID \}\}\n {6}EREVOS_TG_API_HASH: \$\{\{ secrets\.EREVOS_TG_API_HASH \}\}\n {4}permissions:\n/);
  assert.match(MAC, /\n {4}secrets:\n {6}EREVOS_TG_API_ID:\n {8}required: true\n {6}EREVOS_TG_API_HASH:\n {8}required: true\n {2}workflow_dispatch:\n/);
  assert.doesNotMatch(RELEASE + MAC, /secrets: inherit/);
  assert.match(RELEASE, /\n {10}name: erevosplus-macos\n {10}path: desktop-files\n/);
  // Its line in the release's notes, between Linux and Windows, names the file it publishes.
  const file = packageFile('electron', 'macos', 'plus');
  assert.equal(file, 'erevos-plus-macos.dmg');
  assert.match(RELEASE, new RegExp(`MAC_NOTE='- \\*\\*macOS\\*\\* 13 or newer \\(Apple silicon and Intel\\): open ${file.replace(/\./g, '\\.')} `));
  assert.match(RELEASE, /\$LINUX_NOTE\n\n {10}\$MAC_NOTE\n\n {10}\$WINDOWS_NOTE\n/);
  assert.match(MAC, new RegExp(`cp desktop/dist/\\*\\.dmg up/${file.replace(/\./g, '\\.')}\n`));
});

test('a release can leave macOS out, only when told to, and its page then says so, as for Sailfish OS', () => {
  assert.match(RELEASE, /\n {6}macos:\n {8}description: [^\n]+\n {8}type: boolean\n {8}default: true\n/);
  // Out of the run it is neither waited for nor looked for; in it, a Mac's build that failed still stops the release.
  assert.match(RELEASE, /\(!inputs\.macos \|\| needs\.desktop-macos\.result == 'success'\)/);
  assert.match(RELEASE, /- if: \$\{\{ inputs\.desktop && inputs\.macos && !inputs\.bridge \}\}\n {8}uses: [^\n]+\n {8}with:\n {10}name: erevosplus-macos\n/);
  assert.match(RELEASE, /\[ -f files\/erevos-plus-macos\.dmg \] \|\| MAC_NOTE='- \*\*macOS\*\*: not in this release\./);
  assert.match(RELEASE, /\n {10}else\n {12}SAILFISH_NOTE='- \*\*Sailfish OS\*\*: not in this release\./);
});

test('each library is built on a Mac of each kind and joined for both, the app packed for both', () => {
  for (const job of ['tdjson', 'engines', 'session-engine']) {
    const start = MAC.indexOf(`\n  ${job}:\n`);
    assert.ok(start > 0, job);
    const body = MAC.slice(start, MAC.indexOf('\n  # ', start + 1));
    assert.match(body, /- os: macos-15\n {12}arch: arm64\n {10}- os: macos-15-intel\n {12}arch: x86_64\n/, job);
    assert.match(body, /fail-fast: false/, job);
  }
  for (const [part, lib] of [['tdjson-macos', 'libtdjson.dylib'], ['engines-macos', 'liberevos_signal.dylib'], ['engines-macos', 'liberevos_messenger.dylib'], ['session-engine-macos', 'liberevos_session.dylib']]) {
    assert.ok(MAC.includes(`join ${part} ${lib} desktop/`), lib);
  }
  assert.match(MAC, /npx electron-builder --mac dmg --universal --publish never/);
  // Joined already, they are kept as they are in the app's two halves, with koffi's own builds.
  assert.match(read('desktop/set-edition.mjs'), /build\.mac\.x64ArchFiles = '\*\*\/\{koffi\.node,libtdjson\.dylib,liberevos_\*\.dylib\}';/);
  // The names the app loads them by (desktop/telegram.js, desktop/engines.js).
  assert.match(read('desktop/telegram.js'), /process\.platform === 'darwin' \? 'libtdjson\.dylib'/);
  assert.match(read('desktop/engines.js'), /process\.platform === 'darwin' \? 'dylib'/);
});

test('the disk image is opened and started on Apple silicon and on Intel, with every network', () => {
  const smoke = read('scripts/macos-smoke.sh');
  assert.ok((statSync(new URL('../../scripts/macos-smoke.sh', import.meta.url)).mode & 0o111) !== 0);
  assert.equal(MAC.split('run: scripts/macos-smoke.sh up/erevos-plus-macos.dmg\n').length, 3);
  assert.match(MAC, /\n {2}intel:\n {4}needs: dmg\n {4}runs-on: macos-15-intel\n/);
  // As Windows says it (erevosgram.yml), with the Mac's keychain.
  assert.match(smoke, /grep -q "SMOKE OK core=true secrets=encrypted telegram=true engines=signal\+messenger\+session" smoke\.log/);
  assert.match(RELEASE, /SMOKE OK core=true secrets=encrypted telegram=true engines=signal\+messenger\+session/);
  for (const lib of ['tdjson/libtdjson.dylib', 'engines/liberevos_signal.dylib', 'engines/liberevos_messenger.dylib', 'engines/liberevos_session.dylib']) {
    assert.ok(smoke.includes(`$app/Contents/Resources/${lib}`), lib);
  }
});

test('TDLib and Session build for one kind of Mac at a time, from macOS 13 on, OpenSSL checked by its SHA-256', () => {
  const td = read('scripts/build-tdlib-desktop.sh');
  assert.match(td, /\n {2}Darwin\)\n {4}arch="\$\(uname -m\)"\n/);
  assert.match(td, /\nOPENSSL_SHA256=[0-9a-f]{64}\n/);
  assert.match(td, /shasum -a 256 -c -/);
  assert.match(td, /-DCMAKE_OSX_ARCHITECTURES="\$arch"/);
  const session = read('messenger/session-desktop/build.sh');
  assert.match(session, /\n {2}macos\)\n {4}toolchain=\(-DCMAKE_OSX_ARCHITECTURES="\$\(uname -m\)" /);
  assert.match(MAC, /\n {2}MACOSX_DEPLOYMENT_TARGET: "13\.0"\n/);
  assert.equal(JSON.parse(read('desktop/package.json')).build.mac.minimumSystemVersion, '13.0');
});
