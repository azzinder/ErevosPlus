// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Telegram calls keep NTgCalls's WebRTC in a room of its own (Calls.kt): every name of its jar,
// J.N among them, comes from tgcalls.jar first, never from the app's own WebRTC (#217).
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const CALLS = 'modules/erevos-telegram/android/src/full/java/expo/modules/erevostelegram/Calls.kt';

/** The names Calls.kt takes from its own jar, as written in OWN. */
function ownNames(): string[] {
  const list = read(CALLS).match(/private val OWN = listOf\(([^)]*)\)/);
  assert.ok(list, 'OWN is in Calls.kt');
  return [...list[1].matchAll(/"([^"]+)"/g)].map((m) => m[1]);
}

/** As Own.loadClass decides: does this binary name come from tgcalls.jar? */
const fromJar = (name: string) => ownNames().some((prefix) => name.startsWith(prefix));

test('#217 J.N, WebRTC\'s way to its native side, comes from tgcalls.jar, not from the app', () => {
  // The app's WebRTC (org.jitsi:webrtc) has a J.N too, with the same method names: taken from the
  // app, it ran the app's native WebRTC under NTgCalls's classes, and the call crashed.
  assert.ok(fromJar('J.N'));
  for (const name of ['org.webrtc.VideoCodecInfo', 'org.webrtc.SoftwareVideoEncoderFactory', 'org.jni_zero.JniZero', 'io.github.pytgcalls.NTgCalls', 'expo.modules.erevostelegram.calls.Engine']) {
    assert.ok(fromJar(name), name);
  }
  // What is the app's stays the app's: the bridge to it and the platform.
  for (const name of ['expo.modules.erevostelegram.Calls', 'expo.modules.erevostelegram.CallVideo', 'android.content.Context', 'java.util.function.BiConsumer', 'org.json.JSONObject']) {
    assert.ok(!fromJar(name), name);
  }
});

test('#217 Own decides by OWN alone, child-first, and nothing else slips past it', () => {
  const source = read(CALLS);
  assert.match(source, /override fun loadClass\(name: String, resolve: Boolean\): Class<\*> \{\n\s+if \(OWN\.any \{ name\.startsWith\(it\) \}\) \{\n\s+synchronized\(this\) \{\n\s+return findLoadedClass\(name\) \?: findClass\(name\)/);
  // The old guesses ("J", "J$", "N") never matched the binary name J.N.
  assert.doesNotMatch(source, /name == "J"|name == "N"|startsWith\("J\$"\)/);
});
