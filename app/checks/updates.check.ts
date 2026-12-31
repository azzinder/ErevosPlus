// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Reading a release's version.json (lib/updates.ts). Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { test } from 'node:test';

import { templateFile } from './expo-template';
import { buildNumber, buildOf, channelUrl, DOWNLOAD_TRIES, versionPage, isNewer, isReleaseFile, PACKAGE_FILES, packageFile, parseRelease, RELEASES_REPO, stalled } from '../lib/updates';
import { wireOf } from '../lib/update-channel';

const SHA = 'a'.repeat(64);
const url = (name: string) => `https://github.com/${RELEASES_REPO}/releases/download/v0.1.7/${name}`;
const json = (over: Record<string, unknown> = {}) =>
  JSON.stringify({ version: '0.1.7', build: 7, date: '2026-10-19', apk: { url: url('erevos-android.apk'), size: 1000, sha256: SHA }, ...over });

test('a release is read with its package', () => {
  assert.deepEqual(parseRelease(json()), { version: '0.1.7', build: 7, date: '2026-10-19', apk: { url: url('erevos-android.apk'), size: 1000, sha256: SHA }, package: null });
  // The Android package it names, when one of the three editions'; anything else is not told.
  assert.equal(parseRelease(json({ package: 'app.erevos.plus' }))?.package, 'app.erevos.plus');
  assert.equal(parseRelease(json({ package: 'app.erevos.lite' }))?.package, 'app.erevos.lite');
  assert.equal(parseRelease(json({ package: 'com.other' }))?.package, null);
});

test('the version and build must agree', () => {
  assert.equal(parseRelease(json({ build: 8 })), null);
  assert.equal(parseRelease(json({ version: '1.0.7' })), null);
  assert.equal(parseRelease('not json'), null);
});

test('since 2.0.0 a release is read by its name, and Erevos 0.1.16 and before still find it', () => {
  const v2 = json({ name: '2.0.0', version: '0.1.17', build: 17 });
  assert.equal(parseRelease(v2)?.version, '2.0.0');
  assert.equal(parseRelease(v2)?.build, 17);
  assert.equal(isNewer(parseRelease(v2)!, 16), true);
  // What those versions check: a 0.1.<build> version with the same build, which the workflow writes.
  assert.equal(buildOf('0.1.17'), 17);
  const workflow = readFileSync(join(import.meta.dirname, '../../.github/workflows/release.yml'), 'utf8');
  assert.ok(workflow.includes('--arg name "$EREVOS_VERSION" --arg version "0.1.$EREVOS_BUILD" --argjson build "$EREVOS_BUILD"'));
  for (const name of ['2.0', 'v2.0.0', '2.0.0-beta', '02.0.0', 2]) {
    assert.equal(parseRelease(json({ name, version: '2.0.0', build: 17 })), null, String(name));
  }
  assert.equal(parseRelease(json({ name: '2.0.0', build: 0 })), null);
});

test('a test release such as 4.0.0-rc.1 is read by its name too', () => {
  const rc = parseRelease(json({ name: '4.0.0-rc.1', version: '0.1.45', build: 45 }));
  assert.equal(rc?.version, '4.0.0-rc.1');
  assert.equal(isNewer(rc!, 39), true);
  for (const name of ['4.0.0-RC1', '4.0.0rc1', '4.0.0-rc', '4.0.0-rc.0']) {
    assert.equal(parseRelease(json({ name, version: '2.0.0', build: 45 })), null, name);
  }
});

test("the running app's build number: apart from the version since 2.0.0, in it before", () => {
  assert.equal(buildNumber(17, '2.0.0'), 17);
  assert.equal(buildNumber(undefined, '0.1.16'), 16);
  assert.equal(buildNumber(undefined, '2.0.0'), 0);
  assert.equal(buildNumber('17', '2.0.0'), 0);
  assert.equal(buildNumber(undefined, '0.0.1'), 0);
  // app.config.js puts a release's build in extra.build and Android's versionCode.
  const config = createRequire(import.meta.url)('../app.config.js') as (c: { config: Record<string, unknown> }) => Record<string, any>;
  const env = { ...process.env };
  try {
    Object.assign(process.env, { EREVOS_BUILD: '17', EREVOS_VERSION: '2.0.0' });
    const made = config({ config: { version: '0.0.1', android: {}, extra: { other: 1 }, plugins: [] } });
    assert.equal(made.version, '2.0.0');
    assert.equal(made.android.versionCode, 17);
    assert.deepEqual(made.extra, { other: 1, build: 17 });
    delete process.env.EREVOS_BUILD;
    delete process.env.EREVOS_VERSION;
    const local = config({ config: { version: '0.0.1', android: {}, plugins: [] } });
    assert.equal(local.version, '0.0.1');
    assert.equal(local.android.versionCode, undefined);
    assert.equal(buildNumber(local.extra?.build, local.version), 0);
  } finally {
    process.env = env;
  }
});

const appJson = () => (JSON.parse(readFileSync(join(import.meta.dirname, '../app.json'), 'utf8')) as { expo: Record<string, unknown> }).expo;
const INSTALL_PACKAGES = 'android.permission.REQUEST_INSTALL_PACKAGES';

test('the F-Droid build may not install packages, and knows F-Droid updates it; the release build may; a release makes both', () => {
  const config = createRequire(import.meta.url)('../app.config.js') as (c: { config: Record<string, unknown> }) => Record<string, any>;
  const env = { ...process.env };
  try {
    delete process.env.EREVOS_DISTRIBUTION;
    const release = config({ config: appJson() });
    assert.ok(release.android.permissions.includes(INSTALL_PACKAGES));
    assert.equal(release.android.blockedPermissions, undefined);
    assert.equal(release.extra?.distribution, undefined);
    process.env.EREVOS_DISTRIBUTION = 'fdroid';
    const fdroid = config({ config: appJson() });
    assert.equal(fdroid.android.permissions.includes(INSTALL_PACKAGES), false);
    assert.deepEqual(fdroid.android.blockedPermissions, [INSTALL_PACKAGES]);
    assert.equal(fdroid.extra.distribution, 'fdroid');
    // A misspelt one fails the build rather than making the release build by mistake.
    process.env.EREVOS_DISTRIBUTION = 'f-droid';
    assert.throws(() => config({ config: appJson() }), /only "fdroid"/);
    // The ErevosGram build is marked, and never the F-Droid one.
    delete process.env.EREVOS_DISTRIBUTION;
    process.env.EREVOS_TELEGRAM = '1';
    assert.equal(config({ config: appJson() }).extra.edition, 'erevosgram');
    process.env.EREVOS_DISTRIBUTION = 'fdroid';
    assert.throws(() => config({ config: appJson() }), /no Telegram/);
  } finally {
    process.env = env;
  }
  const workflow = readFileSync(join(import.meta.dirname, '../../.github/workflows/release.yml'), 'utf8');
  // The release builds both: the APK Updates installs, as the release build (no
  // EREVOS_DISTRIBUTION), and the F-Droid one as F-Droid builds it (deploy/fdroid/build.sh sets
  // EREVOS_DISTRIBUTION=fdroid), signed with the same key, for F-Droid to compare with its own build.
  assert.match(workflow, /\n {6}APK: erevos-android\.apk\n/);
  assert.doesNotMatch(workflow, /EREVOS_DISTRIBUTION/);
  assert.match(workflow, /\n\s+run: scripts\/fdroid-build\.sh erevos /);
  const build = readFileSync(join(import.meta.dirname, '../../deploy/fdroid/build.sh'), 'utf8');
  assert.match(build, /^export EREVOS_EDITION=\$edition EREVOS_DISTRIBUTION=fdroid /m);
});

test("no build's manifest names Google Play services: expo-image-picker's service is taken out", async () => {
  const require = createRequire(import.meta.url);
  const config = require('../app.config.js') as (c: { config: Record<string, unknown> }) => Record<string, any>;
  assert.ok(config({ config: appJson() }).plugins.includes('./plugins/with-no-gms-entry'));
  const picker = readFileSync(join(import.meta.dirname, '../node_modules/expo-image-picker/android/src/main/AndroidManifest.xml'), 'utf8');
  const named = [...picker.matchAll(/<service\s+android:name="(com\.google\.android\.gms[^"]*)"/g)].map((found) => found[1]);
  const plugin = require('../plugins/with-no-gms-entry.js') as (c: Record<string, unknown>) => { mods: { android: { manifest: (c: unknown) => Promise<any> } } };
  const made = await plugin({ name: 'Erevos', slug: 'erevos' }).mods.android.manifest({
    modResults: { manifest: { $: { 'xmlns:android': 'http://schemas.android.com/apk/res/android' }, application: [{ $: {} }] } },
    modRequest: { platform: 'android', modName: 'manifest' },
    modRawConfig: {},
  });
  const manifest = made.modResults.manifest;
  assert.equal(manifest.$['xmlns:tools'], 'http://schemas.android.com/tools');
  const removed = (manifest.application[0].service as { $: Record<string, string> }[]).filter((service) => service.$['tools:node'] === 'remove').map((service) => service.$['android:name']);
  // Whatever service of Google's the picker names now, the merged manifest leaves it out.
  for (const name of named) assert.ok(removed.includes(name), name);
});

test("React Native's plain views come from modules/erevos-views, put first in MainApplication", async () => {
  const require = createRequire(import.meta.url);
  const config = require('../app.config.js') as (c: { config: Record<string, unknown> }) => Record<string, any>;
  assert.ok(config({ config: appJson() }).plugins.includes('./plugins/with-movable-views'));
  const plugin = require('../plugins/with-movable-views.js') as (c: Record<string, unknown>) => { mods: { android: { mainApplication: (c: unknown) => Promise<any> } } };
  const made = async (contents: string) =>
    (await plugin({ name: 'Erevos', slug: 'erevos' }).mods.android.mainApplication({
      modResults: { language: 'kt', contents },
      modRequest: { platform: 'android', modName: 'mainApplication' },
      modRawConfig: {},
    })).modResults.contents as string;
  const template = templateFile('/MainApplication.kt');
  const once = await made(template);
  // First of the packages, before React Native's own (PackageList's MainReactPackage).
  assert.match(once, /PackageList\(this\)\.packages\.apply \{\n\s+add\(0, expo\.modules\.erevosviews\.MovableViewsPackage\(\)\)\n/);
  assert.equal(await made(once), once);
  await assert.rejects(made(template.replace('PackageList(this).packages.apply {', 'PackageList(this).packages')), /no "PackageList/);
  // The view it gives is React Native's View, by its name.
  const kotlin = readFileSync(join(import.meta.dirname, '../modules/erevos-views/android/src/main/java/expo/modules/erevosviews/MovableViews.kt'), 'utf8');
  assert.match(kotlin, /class MovableViewManager : ReactViewManager\(\)/);
  assert.match(kotlin, /listOf\(ReactViewManager\.REACT_CLASS\)/);
});

test('a package from anywhere else, or without its SHA-256, is not offered', () => {
  for (const apk of [
    { url: 'https://example.com/erevos.apk', size: 1, sha256: SHA },
    { url: `https://github.com/${RELEASES_REPO}/releases/download/../../other/x.apk`, size: 1, sha256: SHA },
    { url: url('erevos-android.apk'), size: 1 },
    { url: url('erevos-android.apk'), size: 0, sha256: SHA },
  ]) {
    assert.equal(parseRelease(json({ apk }))?.apk, null, JSON.stringify(apk));
  }
  assert.equal(isReleaseFile(`https://github.com/${RELEASES_REPO}/releases/download/%2e%2e/%2e%2e/x/y`), false);
  assert.equal(isReleaseFile(`http://github.com/${RELEASES_REPO}/releases/download/v1/x`), false);
});

test('only a newer build of a release is offered, never to a build from a computer', () => {
  // The ErevosGram build takes only its own APK.
  assert.equal(parseRelease(json(), undefined, 'erevosgram')?.apk, null);
  assert.equal(parseRelease(json({ erevosgram: { url: url('erevosgram-android.apk'), size: 9, sha256: SHA } }), undefined, 'erevosgram')?.apk?.url, url('erevosgram-android.apk'));
  const release = parseRelease(json())!;
  assert.equal(buildOf('0.1.7'), 7);
  assert.equal(buildOf('0.0.1'), 0);
  assert.equal(isNewer(release, 6), true);
  assert.equal(isNewer(release, 7), false);
  assert.equal(isNewer(release, 0), false);
});

test('a computer is told the file of its own package, as the release names it', () => {
  assert.equal(packageFile('electron', 'windows', 'erevos'), 'erevos-windows-x64-setup.exe');
  assert.equal(packageFile('electron', 'portable', 'erevos'), 'erevos-portable-x64.zip');
  assert.equal(packageFile('electron', 'linux-appimage', 'erevos'), 'erevos-linux-x86_64.AppImage');
  assert.equal(packageFile('sailfish', '', 'erevos'), 'erevos-sailfish-aarch64.rpm');
  // A shell that does not say, or says something else, gets the general note.
  assert.equal(packageFile('electron', '', 'erevos'), null);
  assert.equal(packageFile('electron', 'constructor', 'erevos'), null);
  assert.equal(packageFile(null, 'windows', 'erevos'), null);
  // Erevos+'s own files (erevosgram.yml), never Erevos's; none for Erevos Lite.
  assert.equal(packageFile('electron', 'windows', 'plus'), 'erevos-plus-windows-x64-setup.exe');
  assert.equal(packageFile('electron', 'linux', 'plus'), 'erevos-plus-linux-x86_64.pacman');
  assert.equal(packageFile('electron', 'linux-appimage', 'plus'), 'erevos-plus-linux-x86_64.AppImage');
  assert.equal(packageFile('sailfish', '', 'plus'), 'erevos-plus-sailfish-aarch64.rpm');
  assert.equal(packageFile('sailfish', '', 'lite'), null);
  assert.equal(packageFile('electron', 'windows', 'lite'), null);
  const plusWorkflow = readFileSync(join(import.meta.dirname, '../../.github/workflows/erevosgram.yml'), 'utf8');
  for (const system of ['windows', 'windows-portable', 'linux', 'linux-appimage']) {
    const file = packageFile('electron', system, 'plus')!;
    assert.ok(plusWorkflow.includes(file), file);
  }
  assert.ok(plusWorkflow.includes(packageFile('sailfish', '', 'plus')!));
  // Each is a file the release workflow publishes, and desktop/main.js says each name.
  const workflow = readFileSync(join(import.meta.dirname, '../../.github/workflows/release.yml'), 'utf8');
  const shell = readFileSync(join(import.meta.dirname, '../../desktop/main.js'), 'utf8');
  for (const [system, file] of PACKAGE_FILES) {
    assert.ok(workflow.includes(file), file);
    assert.ok(shell.includes(`'${system}'`), system);
  }
});

test('every app the Erevos+ release builds knows its build number, or Check for updates would find none', () => {
  // Without EREVOS_BUILD an app takes itself for one built by hand (app/app.config.js extra.build,
  // app/updates.tsx), and says no more than what the newest release is: so it was in the Linux,
  // Windows and macOS apps of 3.1.0 and 3.1.1.
  const jobs = (name: string) => {
    const text = readFileSync(join(import.meta.dirname, '../../.github/workflows', name), 'utf8');
    return text.slice(text.indexOf('\njobs:\n')).split(/\n(?= {2}[a-z][\w-]*:\n)/).slice(1);
  };
  let made = 0;
  for (const name of ['erevosgram.yml', 'erevosplus-macos.yml', 'erevosplus-sailfish.yml']) {
    for (const job of jobs(name)) {
      if (!/expo (export|prebuild)|build-web\.sh/.test(job.replace(/^ *#.*$/gm, ''))) continue;
      made++;
      const env = /\n {4}env:\n((?: {6}.*\n)+)/.exec(job)?.[1] ?? '';
      assert.match(env, /^ {6}EREVOS_VERSION: \$\{\{ inputs\.version \}\}$/m, `${name}: ${job.slice(0, 40)}`);
      assert.match(env, /^ {6}EREVOS_BUILD: \$\{\{ inputs\.build \}\}$/m, `${name}: ${job.slice(0, 40)}`);
    }
  }
  // Android, the web app, Linux with Windows, macOS, Sailfish OS.
  assert.equal(made, 5);
  const release = readFileSync(join(import.meta.dirname, '../../.github/workflows/erevosgram.yml'), 'utf8');
  for (const name of ['macos', 'sailfish']) assert.match(release, new RegExp(`uses: \\./\\.github/workflows/erevosplus-${name}\\.yml\n {4}with:\n {6}version: \\$\\{\\{ inputs\\.version \\}\\}\n {6}build: \\$\\{\\{ inputs\\.build \\}\\}\n`));
});

test('Erevos+ on a computer and on Sailfish OS reads its own channels through the shell, never Erevos’s latest', () => {
  const shell = readFileSync(join(import.meta.dirname, '../../desktop/main.js'), 'utf8');
  // The shell reads only Erevos+'s channels, and only in Erevos+, at the address the app names for them.
  assert.ok(shell.includes(`const CHANNELS = EDITION.PLUS ? new Set(['${wireOf('plus')}', '${wireOf('plus-beta')}']) : new Set();`));
  const made = /const CHANNEL_URL = \(wire\) => `([^`]*)`/.exec(shell)?.[1];
  assert.ok(made);
  for (const name of ['plus', 'plus-beta'] as const) assert.equal(made.replace('${wire}', wireOf(name)), channelUrl(name));
  assert.ok(shell.includes("if (channel !== null && !CHANNELS.has(channel)) return new Response('', { status: 400 });"));
  // Sailfish OS's shell the same (sailfish/src/shellserver.cpp): only in Erevos+ (edition.h), and nothing else is asked for.
  const sailfish = readFileSync(join(import.meta.dirname, '../../sailfish/src/shellserver.cpp'), 'utf8');
  assert.ok(/#ifdef EREVOS_PLUS\n(\/\/.*\n)*/.test(sailfish) && sailfish.includes(`const QStringList Channels = {QStringLiteral("${wireOf('plus')}"), QStringLiteral("${wireOf('plus-beta')}")};\n#else\nconst QStringList Channels;\n#endif`));
  const sailfishMade = /const char ChannelUrl\[\] = "([^"]*)";/.exec(sailfish)?.[1];
  assert.ok(sailfishMade);
  for (const name of ['plus', 'plus-beta'] as const) assert.equal(sailfishMade.replace('%1', wireOf(name)), channelUrl(name));
  // The screen asks for them in Erevos+'s app there (app/updates.tsx).
  const screen = readFileSync(join(import.meta.dirname, '../app/updates.tsx'), 'utf8');
  assert.ok(screen.includes("const SHELL_CHANNEL: Channel | null = SHELL !== null && INSTALLED_EDITION === 'plus' ? channelOf({}, VERSION) : null;"));
  assert.ok(screen.includes('await fetchChannelRelease(SHELL_CHANNEL, channelFrom)'));
  // Its download page is the version's own release, where the workflow puts its package, not the
  // channel's, which holds only version.json.
  assert.ok(screen.includes('(SHELL_CHANNEL ? versionPage(found) : channelPage(found.channel))'));
  assert.equal(versionPage({ version: '3.1.0-rc.9', build: 120, date: '', apk: null, channel: 'plus' }), `https://github.com/${RELEASES_REPO}/releases/tag/v3.1.0-rc.9`);
  const workflow = readFileSync(join(import.meta.dirname, '../../.github/workflows/erevosgram.yml'), 'utf8');
  assert.ok(workflow.includes('RELEASES_REPO: azzinder/erevos-releases'));
  assert.ok(workflow.includes('gh release create "v$EREVOS_VERSION" files/* --repo "$RELEASES_REPO"'));
  assert.ok(workflow.includes('if [ -d desktop-files ]; then rm -f desktop-files/part-portable-*.zip; mv desktop-files/* files/; DESKTOP=1; fi'));
});

test('a download whose connection stalls or breaks is tried again; one that cannot work is not', () => {
  // As Android gives them for the APK's download (expo-file-system over OkHttp).
  for (const message of [
    "Call to function 'FileSystem.downloadFileAsync' has been rejected.\n→ Caused by: java.net.SocketTimeoutException: timeout",
    'java.net.SocketTimeoutException: Read timed out',
    'java.net.SocketException: Connection reset',
    'java.io.IOException: unexpected end of stream on https://github.com/...',
    'okhttp3.internal.http2.StreamResetException: stream was reset: CANCEL',
  ]) {
    assert.equal(stalled(new Error(message)), true, message);
  }
  for (const message of ['java.net.UnknownHostException: Unable to resolve host "github.com"', 'No space left on device', 'Response code 404']) {
    assert.equal(stalled(new Error(message)), false, message);
  }
  assert.equal(stalled('java.net.SocketTimeoutException: timeout'), true);
  assert.equal(stalled(null), false);
  assert.ok(DOWNLOAD_TRIES >= 2);
});

test("Android's installer opens in a task of its own, so its last Open opens the new Erevos (#221)", () => {
  const install = readFileSync(join(import.meta.dirname, '../lib/android-installer.ts'), 'utf8');
  assert.match(install, /const FLAG_ACTIVITY_NEW_TASK = 0x10000000;/);
  assert.match(install, /type: 'application\/vnd\.android\.package-archive',\s*flags: FLAG_GRANT_READ_URI_PERMISSION \| FLAG_ACTIVITY_NEW_TASK,/);
});
