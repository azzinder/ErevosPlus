// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// A file still on its way as its chat is opened again (#307), in what only this edition has: Telegram's
// bubbles say so, and an XMPP or Nostr chat does not ask about the phone's address a second time,
// with nobody having tapped. Read from the screens' own words, which no check here can draw.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const source = (path: string) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test("a file being fetched is joined without asking about the phone's address again", () => {
  assert.match(source('app/xmpp-chat.tsx'), /async function fetchFile\(file: XmppFile\)[^{]*\{\n(?:\s*\/\/.*\n)*\s*if \(xmppFileGoing\(file\)\) return xmppFile\(file\);/);
  assert.match(source('app/nostr-chat.tsx'), /async function fetchTheirs\([^{]*\{\n(?:\s*\/\/.*\n)*\s*if \(nostrDmFileGoing\(file\)\) return nostrDmFile\(file, key\);/);
});

test('a Telegram file being fetched says so as its chat or thread opens', () => {
  const bubble = source('components/telegram-bubble.tsx');
  assert.match(bubble, /fileGoing = .*files\[fileId\]\?\.downloading === true;/);
  assert.match(bubble, /<NetworkFile .*going=\{\(\) => going\?\.\(file\.file!\) === true\}/);
  for (const screen of ['app/telegram-chat.tsx', 'app/telegram-thread.tsx']) assert.match(source(screen), /going=\{\(fileId\) => fileGoing\(fileId, where\)\}/, screen);
});
