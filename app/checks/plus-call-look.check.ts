// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+'s Telegram and Signal calls look as Erevos's own call screen does (#152): the Silk, the
// face in a halo, the encryption in a pill, and the buttons with pictures on glass, End wide.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');

test('the look has the Silk, the halo, the pill and the glass', () => {
  const look = read('components/plus-call-look.tsx');
  assert.match(look, /<Silk ground=\{CALL_GROUND\} accent=\{colors\.primary\} dark moving=\{motion && going\} \/>/);
  assert.match(look, /<Halo size=\{FACE\} breathing=\{going\}>/);
  assert.match(look, /styles\.pill/);
  assert.match(look, /overVideo \? styles\.trayOverVideo : null/);
});

test('Telegram\'s and Signal\'s calls use it, with the buttons\' pictures and a wide Hang up', () => {
  for (const file of ['components/telegram-call.tsx', 'components/signal-call.tsx']) {
    const text = read(file);
    assert.match(text, /<PlusCallLook/, file);
    assert.match(text, /import \{ (?:ClearAnswer, )?Round \} from '\.\/call-screen';/, file);
    assert.match(text, /<CallEnd title=\{t\('Hang up'\)\}/, file);
    assert.match(text, /title=\{t\('Answer'\)\} color=\{CALL_ANSWER\} icon=/, file);
    // No round of words only, as before #152.
    assert.doesNotMatch(text, /function Round\(/, file);
    for (const round of text.match(/<Round [^\n]*/g) ?? []) assert.match(round, /icon=/, round);
  }
  // Telegram's four emoji stay, under the time.
  assert.match(read('components/telegram-call.tsx'), /below=\{[\s\S]*call\.emojis\.join/);
});

test('in Clear view a Telegram or Signal call rings with Erevos\'s large Answer and framed Decline (Κ5)', () => {
  assert.match(read('components/call-screen.tsx'), /export function ClearAnswer\(/);
  for (const file of ['components/telegram-call.tsx', 'components/signal-call.tsx']) {
    const code = read(file);
    assert.match(code, /import \{ ClearAnswer, Round \} from '\.\/call-screen';/, file);
    assert.match(code, /\{over \? null : ringing && look\.clear \? \(\n.*\n\s+<ClearAnswer onAnswer=\{\(\) => answer\(false\)\} onVideo=\{call\.video && \w+ \? \(\) => answer\(true\) : undefined\} onDecline=\{hangUp\} \/>/, file);
    // Read with the other hooks, before any early return.
    assert.match(code, /CallScreen\(\{[^\n]*\) \{\n  const insets = useSafeAreaInsets\(\);\n  const \{ look \} = useTheme\(\);/, file);
  }
});
