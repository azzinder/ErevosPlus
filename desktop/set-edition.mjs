// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

/**
 * Makes this folder build Erevos+ (`node set-edition.mjs plus`) instead of the plain Erevos, before
 * electron-builder runs (.github/workflows/erevosgram.yml): its package.json is rewritten with
 * Erevos+'s name, appId, files and words, so that the two are apps of their own, installed side by
 * side, each with its own data (edition.js). Any other edition leaves package.json as it is.
 */

import { readFileSync, writeFileSync } from 'node:fs';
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
build.portable.artifactName = 'erevos-plus-windows-${arch}-portable.${ext}';

writeFileSync(file, `${JSON.stringify(pkg, null, 2)}\n`);
console.log(`package.json now builds ${NAME} (${build.appId}).`);
