// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+ says its own name for this app, and keeps «Erevos» where the words speak of the
// contact's app, which may be the plain Erevos (lib/edition-keeps.ts, {=Erevos} in the guide):
// here, what a chat says of whether their phone takes messages in the background (#227), and of a file
// too large for their older Erevos (#273).
// checks/edition.check.ts cannot see a keep that is missing. Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { guideNamed } from '../lib/edition';
import { editionSource } from '../lib/guide';
import { KEEPS_EREVOS } from '../lib/edition-keeps';
import { setLang, tFor } from '../lib/i18n';
import { whatsNewFor } from '../lib/whats-new';

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');

// What a chat says of the contact's phone and of their Erevos (components/phone-takes.tsx).
const THEIRS = [
  'Yes · took a message {when} with Erevos closed',
  'Their Erevos was last open {when}.',
  'It last took one with Erevos closed {when}.',
  'It has not been seen taking a message with Erevos closed yet.',
  'Usually it is one of these: the phone is off or has no internet, Android stopped Erevos in the background, or they chose to appear offline, and then their phone does not say that messages came. They arrive as soon as it connects.',
];

test('what a chat says of their phone names their Erevos, never Erevos+ (#227)', async () => {
  const takes = read('components/phone-takes.tsx') + read('lib/phone-takes.ts');
  const flags = globalThis as { __EREVOS_PLAIN_NAMES__?: boolean };
  const was = flags.__EREVOS_PLAIN_NAMES__;
  try {
    flags.__EREVOS_PLAIN_NAMES__ = false;
    for (const lang of ['en', 'el', 'de'] as const) {
      await setLang(lang);
      for (const text of THEIRS) {
        assert.ok(KEEPS_EREVOS.has(text), text);
        // Still words of that screen: not left over from words that changed.
        assert.ok(takes.includes(text.replace(/'/g, "\\'")) || takes.includes(text), text);
        const said = tFor('plus', text, { when: '10:00' });
        assert.doesNotMatch(said, /Erevos\+/, `${lang}: ${said}`);
        assert.match(said, /Erevos/, `${lang}: ${said}`);
      }
      // This app's own words there still say its name.
      assert.match(tFor('plus', 'Say when I open and close Erevos'), /Erevos\+/);
    }
  } finally {
    await setLang('en');
    flags.__EREVOS_PLAIN_NAMES__ = was;
  }
});

// A file over 100 MB (#273): the words an older Erevos of theirs shows of it, sent by this app, and what
// this app says of them to whoever sent it. The contact may have the plain Erevos.
const OF_A_LARGE_FILE: [string, string][] = [
  ['lib/attachments.ts', 'A file of {size}, too large for this version of Erevos. Update Erevos, then ask for it again.'],
  ['app/chat.tsx', 'File sent through the server, end-to-end encrypted. If their Erevos is older and does not take files over 100 MB, they see a line that asks them to update.'],
  ['components/group-media.tsx', 'Sent. A member whose Erevos is older and does not take files over 100 MB sees a line that asks to update it.'],
];

test("what is said of a file too large for their older Erevos never names it Erevos+, and What's new says whose chats take 200 MB (#273)", async () => {
  const flags = globalThis as { __EREVOS_PLAIN_NAMES__?: boolean };
  const was = flags.__EREVOS_PLAIN_NAMES__;
  const news = whatsNewFor('99.0.0', 'plus').flatMap((v) => v.forYou).filter((text) => text.startsWith('**Files of up to 200 MB**'));
  assert.equal(news.length, 1);
  try {
    flags.__EREVOS_PLAIN_NAMES__ = false;
    for (const lang of ['de', 'el', 'en', 'es', 'fr', 'it', 'pt', 'sh'] as const) {
      await setLang(lang);
      for (const [file, text] of OF_A_LARGE_FILE) {
        assert.ok(read(file).includes(text), text);
        for (const edition of ['plus', 'lite'] as const) {
          const said = tFor(edition, text, { size: '150 MB' });
          assert.match(said, /Erevos/, `${lang}: ${said}`);
          assert.doesNotMatch(said, /Erevos(?:\+| Lite)/, `${lang}: ${said}`);
        }
      }
      // Its own chats: a Signal or a Matrix chat here keeps that network's size.
      const [first] = tFor('plus', news[0]!).split(',');
      assert.match(first!, /^\*\*.*200 M[Bo]\*\* .*Erevos\+/, `${lang}: ${first}`);
    }
  } finally {
    await setLang('en');
    flags.__EREVOS_PLAIN_NAMES__ = was;
  }
});

test('the guide says the same of their Erevos, in every language (#227)', () => {
  for (const lang of ['de', 'el', 'en', 'es', 'fr', 'it', 'pt', 'sh'] as const) {
    // The paragraph of the line over where you write: three times their Erevos, each kept as written.
    const lines = read(`guide/${lang}.ts`).split('\n').filter((line) => (line.match(/✓✓/g)?.length ?? 0) >= 2 && line.includes('{=Erevos}'));
    assert.equal(lines.length, 1, lang);
    const [line] = lines;
    assert.equal(line.match(/\{=Erevos\}/g)?.length, 3, lang);
    assert.doesNotMatch(line.replace(/\{=Erevos\}/g, ''), /(?<![\w/.-])Erevos(?![\w+/-])/, lang);
    const said = guideNamed(line, 'plus');
    assert.doesNotMatch(said, /Erevos\+|\{=/, lang);
    assert.equal(said.match(/Erevos/g)?.length, 3, lang);
  }
});

// The VPN page and the guide say what is post-quantum in Erevos+ (#228): Erevos's own line there
// says «in chats», which in Erevos+ would read as the other networks' chats too.
const QUANTUM = "Only Erevos's own chats and small groups are post-quantum. Telegram, Session, Messenger, Matrix, XMPP and Nostr encrypt in their own way, which is not post-quantum; on Signal, only chats with one person are.";

test('the VPN page says only its own chats are post-quantum, in Erevos+\'s name (#228)', async () => {
  const note = read('components/vpn-plus-note.tsx');
  assert.ok(note.includes(QUANTUM.replace(/'/g, "\\'")));
  assert.match(read('app/vpn.tsx'), /<VpnPlusQuantum \/>/);
  const flags = globalThis as { __EREVOS_PLAIN_NAMES__?: boolean };
  const was = flags.__EREVOS_PLAIN_NAMES__;
  try {
    flags.__EREVOS_PLAIN_NAMES__ = false;
    for (const lang of ['en', 'de', 'el', 'es', 'fr', 'it', 'pt', 'sh'] as const) {
      await setLang(lang);
      const said = tFor('plus', QUANTUM);
      if (lang !== 'en') assert.notEqual(said, QUANTUM, `${lang}: not translated`);
      assert.match(said, /Erevos\+/, lang);
      assert.ok(said.includes('Telegram, Session, Messenger, Matrix, XMPP') && said.includes('Signal'), lang);
    }
  } finally {
    flags.__EREVOS_PLAIN_NAMES__ = was;
    await setLang('en');
  }
});

test('the guide says it too, in Erevos+ only, in every language (#228)', () => {
  for (const lang of ['de', 'el', 'en', 'es', 'fr', 'it', 'pt', 'sh'] as const) {
    const source = read(`guide/${lang}.ts`);
    const lines = source.split('\n').filter((line) => line.startsWith('- [+] ') && line.includes('Telegram, Session, Messenger, Matrix, XMPP'));
    assert.equal(lines.length, 1, lang);
    // Right after Erevos's own point on post-quantum, the one on the PresharedKey and Mullvad's.
    const all = source.split('\n');
    const at = all.indexOf(lines[0]);
    const point = all.slice(all.slice(0, at).findLastIndex((line) => line.startsWith('- ')), at).join('\n');
    assert.ok(point.includes('PresharedKey') && point.includes('Mullvad'), lang);
    assert.ok(editionSource(source, 'plus').includes(lines[0].slice('- [+] '.length)), lang);
    assert.ok(!editionSource(source, 'erevos').includes('Telegram, Session, Messenger, Matrix, XMPP'), lang);
    assert.ok(!editionSource(source, 'lite').includes('Telegram, Session, Messenger, Matrix, XMPP'), lang);
  }
});

test("Erevos+'s own workflow signs its APK for Android 17 too, after Gradle, with the pair checked before the long build", () => {
  const text = readFileSync(join(import.meta.dirname, '../../.github/workflows/erevosgram.yml'), 'utf8');
  const steps = ['apk-sign-pair.sh --check', './gradlew assembleRelease', 'apk-sign-pair.sh app/android/app/build/outputs/apk/release/app-release.apk', '- name: Check the APK'].map((part) => text.indexOf(part));
  assert.ok(steps[0] > 0);
  assert.deepEqual(steps, [...steps].sort((a, b) => a - b));
});
