// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

/**
 * Makes this folder build Erevos+ (`node set-edition.mjs plus`) instead of the plain Erevos, before
 * electron-builder runs (.github/workflows/erevosgram.yml): its package.json is rewritten with
 * Erevos+'s name, appId, files and words, so that the two are apps of their own, installed side by
 * side, each with its own data (edition.js). Any other edition leaves package.json as it is.
 */

import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const edition = process.argv[2];
if (edition !== 'plus') {
  if (edition !== 'erevos') throw new Error(`No such edition: ${edition}`);
  process.exit(0);
}

const file = fileURLToPath(new URL('./package.json', import.meta.url));
const pkg = JSON.parse(readFileSync(file, 'utf8'));
const NAME = 'Erevos+';

/** Erevos's own words in a package's text, as Erevos+ says them (and «server», its word for a relay). */
const named = (text) => text.replace(/\bErevos\b(?!\+)/g, NAME).replace(/\brelay\b/g, 'server');

pkg.name = 'erevos-plus';
pkg.productName = NAME;
pkg.desktopName = 'erevos-plus.desktop';
pkg.erevosEdition = 'plus';
pkg.description = 'Erevos with Matrix, XMPP and Nostr too, in one private app';
pkg.homepage = 'https://github.com/azzinder/ErevosPlus';

const build = pkg.build;
build.appId = 'app.erevos.plus';
build.productName = NAME;
build.linux.executableName = 'erevos-plus';
build.linux.artifactName = 'erevos-plus-${arch}.${ext}';
build.linux.description = 'End-to-end encrypted chats through servers you choose, with no account, phone number or email, and your Matrix, XMPP and Nostr chats beside them.';
build.mac.artifactName = 'erevos-plus-macos-${arch}.${ext}';
for (const [key, text] of Object.entries(build.mac.extendInfo)) build.mac.extendInfo[key] = named(text);
build.nsis.artifactName = 'erevos-plus-windows-${arch}-setup.${ext}';
// The portable app is a zip the workflow packs from the unpacked app (erevosgram.yml), not a target of its own.

// Telegram (telegram.js): koffi, which loads TDLib, with only the builds for the systems Erevos+ is
// made for; TDLib itself, built by the workflow into tdjson/, beside the app; the API id and hash it
// wrote into telegram-keys.json. The plain Erevos has none of them.
const KOFFI_BUILDS = ['linux_x64', 'win32_x64', 'darwin_arm64', 'darwin_x64'];
build.files = build.files.filter((f) => f !== '!node_modules/koffi{,/**}');
build.files.push(
  'telegram-keys.json',
  '!node_modules/koffi/{src,vendor,doc}{,/**}',
  ...readdirSync(fileURLToPath(new URL('./node_modules/koffi/build/koffi/', import.meta.url)))
    .filter((name) => !KOFFI_BUILDS.includes(name))
    .map((name) => `!node_modules/koffi/build/koffi/${name}{,/**}`),
);
build.extraResources = [...(build.extraResources ?? []), { from: 'tdjson', to: 'tdjson', filter: ['**/*'] }];
// Signal, Messenger and Session (engines.js): their engines, built by the workflow into engines/,
// beside the app (Session's library); Session's own engine (session/) with the app.
build.extraResources.push({ from: 'engines', to: 'engines', filter: ['**/*'] });
build.files.push('session/*.js', 'session/english.txt', 'session/seed*.pem');
// On a Mac, one app for Apple silicon and Intel (--universal): TDLib and the engines come already
// made for both (erevosplus-macos.yml joins them), and koffi has a build for each, so these are the
// same file in both halves and are kept as they are, not joined again.
build.mac.x64ArchFiles = '**/{koffi.node,libtdjson.dylib,liberevos_*.dylib}';

writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);

// The portable app's note (PORTABLE.txt, packed into its zip by erevosgram.yml) names Erevos+, its
// Erevos+.exe and its folder Erevos+.
const portable = new URL('./PORTABLE.txt', import.meta.url);
writeFileSync(portable, named(readFileSync(portable, 'utf8')));
console.log(`package.json now builds ${NAME} (${build.appId}).`);
