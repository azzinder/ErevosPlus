// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+ says its own name for this app, and keeps «Erevos» where the words speak of the
// contact's app, which may be the plain Erevos (lib/edition-keeps.ts, {=Erevos} in the guide):
// here, what a chat says of whether their phone takes messages in the background (#227).
// checks/edition.check.ts cannot see a keep that is missing. Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

import { guideNamed } from '../lib/edition';
import { KEEPS_EREVOS } from '../lib/edition-keeps';
import { setLang, tFor } from '../lib/i18n';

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
