// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Every build of Messenger's engine takes the Go that messenger/go.mod names. The APK's machine has
// lyrebird's Go, an older one, and is told to fetch no other by itself: the engine's Go has to be
// asked for by name there, or the APK stops at messengerCore (#266).

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (file: string) => readFileSync(new URL(`../../${file}`, import.meta.url), 'utf8');
const gradle = read('app/modules/erevos-messenger/android/build.gradle');
const script = read('messenger/gomobile.sh');

test('messenger/go.mod names the Go of its engine, no older than it asks for', () => {
  const mod = read('messenger/go.mod');
  const named = /^toolchain go(\d+)\.(\d+)\.(\d+)$/m.exec(mod);
  const least = /^go (\d+)\.(\d+)/m.exec(mod);
  assert.ok(named && least);
  assert.ok(Number(named[1]) > Number(least[1]) || Number(named[2]) >= Number(least[2]));
});

test('the APK builds it with that Go, and gomobile and gobind too', () => {
  const core = gradle.slice(gradle.indexOf("tasks.register('messengerCore'"), gradle.indexOf("tasks.register('messengerCoreUnpack'"));
  assert.match(gradle, /def goNamed = new File\(messenger, 'go\.mod'\)/);
  assert.match(core, /environment 'GOTOOLCHAIN', goNamed\n/);
  assert.match(script, /^GOTOOLCHAIN=\$\(sed .*\/go\.mod"\)$/m);
  assert.ok(script.indexOf('export GOTOOLCHAIN') < script.indexOf('go install'));
  const apk = read('.github/workflows/erevosgram.yml');
  assert.match(apk, /sh messenger\/gomobile\.sh\n/);
  assert.doesNotMatch(apk, /go install golang\.org\/x\/mobile/);
});

test('the computers’ engines take it from messenger/go.mod', () => {
  for (const file of ['erevosgram.yml', 'erevosplus-macos.yml']) {
    const text = read(`.github/workflows/${file}`);
    const build = text.indexOf('-buildmode=c-shared');
    assert.ok(build > 0, file);
    const setup = text.lastIndexOf('actions/setup-go@', build);
    assert.match(text.slice(setup, build), /^\s*go-version-file: messenger\/go\.mod$/m, file);
  }
});

test('GitHub builds the engine at each push as the APK does, with the same words', () => {
  const go = read('.github/workflows/go.yml');
  const job = go.slice(go.indexOf('\n  messenger-android:'));
  assert.match(job, /go-version-file: transports\/go\.mod/);
  const command = /commandLine gomobile, (.*), '-o',/.exec(gradle)?.[1];
  assert.ok(command);
  const flags = [...command.matchAll(/'([^']*)'/g)].map((m) => (m[1].includes(' ') ? `'${m[1]}'` : m[1])).join(' ');
  assert.ok(job.includes(`gomobile ${flags} -o `), flags);
});
