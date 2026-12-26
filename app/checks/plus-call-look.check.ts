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
    assert.match(code, /CallScreen\(\{[^\n]*\) \{\n  const \{ look \} = useTheme\(\);/, file);
  }
});

test('our own small picture goes where a finger takes it in Telegram\'s and Signal\'s calls, as in Erevos\'s own (#279)', () => {
  const look = read('components/plus-call-look.tsx');
  assert.match(look, /<OwnPicture spot=\{ownSpot\} top=\{insets\.top\} bottom=\{trayHigh\}>\s*\{own\}\s*<\/OwnPicture>/);
  // The buttons' height as they are now, and another call's picture back in the corner.
  assert.match(look, /styles\.trayPlace[^\n]*onLayout=\{\(e\) => setTrayHigh\(e\.nativeEvent\.layout\.height\)\}/);
  assert.match(look, /if \(!going\) ownSpot\.current = CORNER;\n  \}, \[going\]\);/);
  for (const file of ['components/telegram-call.tsx', 'components/signal-call.tsx']) {
    const code = read(file);
    assert.match(code, /own=\{pictures && Video && call\.camera \? <Video side="local" style=\{StyleSheet\.absoluteFill\} \/> : null\}/, file);
    assert.equal(code.split('side="local"').length, 2, file);
  }
});

test('and in Session\'s, whose screen is its own: moved, never resized, back in the corner with the next call (#279)', () => {
  const calls = '../messenger/android/app/src/main/java/eu/erevos/messenger/calls/';
  const screen = read(`${calls}SessionCallActivity.kt`);
  assert.match(screen, /local\.setOnTouchListener \{ _, e ->/);
  assert.match(screen, /SessionCalls\.ownSpot = kept\(OwnSpot\(from\.x \+ e\.rawX - downX, from\.y \+ e\.rawY - downY\)\)/);
  assert.match(screen, /root\.addOnLayoutChangeListener \{[^\n]*-> place\(\) \}/);
  // The last one drawn, so nothing over it takes the finger.
  assert.ok(screen.indexOf('root.addView(local,') > screen.indexOf('root.addView(during,'));
  assert.match(read(`${calls}SessionCalls.kt`), /private fun begin\(\) \{\n\s*ownSpot = OwnSpot\(\)/);
  // The app builds the engines' files by name (the module's build.gradle).
  assert.ok(read('modules/erevos-messenger/android/build.gradle').includes("'eu/erevos/messenger/calls/OwnPicture.kt'"));
});
