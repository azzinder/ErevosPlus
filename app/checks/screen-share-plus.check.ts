// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// The screen shown in a call (#284) beside Erevos+'s own networks: their notices name no one in the
// picture, an XMPP or an older Matrix call neither shows a screen nor takes one, and the words say
// which app they speak of. Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, test } from 'node:test';

import { Call, currentCall, type OpenScreen, type Rtc } from '../lib/call';
import type { CallSignal } from '../lib/call-signal';
import { guideNamed } from '../lib/edition';
import { setLang, tFor } from '../lib/i18n';
import { NEXT, VERSIONS } from '../lib/whats-new';
import { fakeRtc, FakeStream, FakeTrack } from './fake-rtc';

const read = (file: string) => readFileSync(new URL(`../${file}`, import.meta.url), 'utf8');
const settle = () => new Promise((resolve) => setTimeout(resolve, 40));

afterEach(() => currentCall()?.hangUp());

/** What a file says without its comments. */
const code = (source: string) => source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|\s)\/\/.*$/gm, '$1');

/** Every Kotlin and Java file that goes into the Android app: the modules', and those of messenger/ that the build takes. */
function built(): string[] {
  const found: string[] = [];
  const walk = (dir: string) => {
    for (const each of readdirSync(new URL(`../${dir}/`, import.meta.url), { withFileTypes: true })) {
      if (each.isDirectory()) {
        if (!['build', 'node_modules', 'test', 'androidTest'].includes(each.name)) walk(`${dir}/${each.name}`);
      } else if (/\.(kt|java)$/.test(each.name)) found.push(`${dir}/${each.name}`);
    }
  };
  walk('modules');
  // The engines erevos-messenger compiles from messenger/ (its build.gradle, messengerKotlin).
  const gradle = read('modules/erevos-messenger/android/build.gradle');
  const taken = gradle.slice(gradle.indexOf("tasks.register('messengerKotlin'"), gradle.indexOf("tasks.register('messengerAssets'"));
  const names = [...taken.matchAll(/'(eu\/erevos\/[^']+)'/g)].map((m) => m[1]!);
  assert.ok(names.length > 5, 'what is taken of messenger/ was not read');
  for (const name of names) {
    const path = `../messenger/android/app/src/main/java/${name}`;
    if (path.endsWith('/**')) walk(path.slice(0, -3));
    else found.push(path);
  }
  return found;
}

test('every notice of the Android app names no one, or looks first whether the screen is shown', () => {
  // These say how many, what kind, or what Erevos does: never who, nor what was written.
  const nameless = ['erevoscall/Notices.kt', 'erevosdevice/Backups.kt', 'erevosdevice/Installs.kt', 'erevosdevice/Reminders.kt', 'erevosdevice/ScreenShare.kt', 'erevosdevice/Updates.kt'];
  const named: string[] = [];
  for (const file of built()) {
    const source = code(read(file));
    if (!/\bNotification(?:Compat)?\.Builder\(/.test(source)) continue;
    if (nameless.some((each) => file.endsWith(`/${each}`))) continue;
    named.push(file.split('/').pop()!);
    assert.match(source, /System\.getProperty\("erevos\.sharing"\) [!=]= null|ScreenShare\.on\b/, `${file} makes a notice: it must look at erevos.sharing, or be said above to name no one`);
  }
  assert.deepEqual(named.sort(), ['Birthdays.kt', 'CallNotices.kt', 'LivePlace.kt', 'SessionCalls.kt', 'SmsStore.kt']);
  // Telegram, Signal, Messenger, Matrix, XMPP and Nostr tell of theirs through Notices.kt, which takes a number and a kind alone.
  const call = read('modules/erevos-call/android/src/main/java/expo/modules/erevoscall/ErevosCallModule.kt');
  assert.match(call, /Function\("tellMessages"\) \{ count: Int, quiet: Boolean\?, sound: String\? ->/);
  assert.match(call, /Function\("tellMessagesAs"\) \{ count: Int, quiet: Boolean\?, sound: String\?, level: String\? ->/);
});

test("a Session call that comes, or was missed, while the screen is shown is of no one in its notice", () => {
  const source = code(read('../messenger/android/app/src/main/java/eu/erevos/messenger/calls/SessionCalls.kt'));
  // Asked as each notice is made, not kept from before the screen was shown.
  assert.match(source, /private val screenShown: Boolean\s+get\(\) = System\.getProperty\("erevos\.sharing"\) != null/);
  assert.match(source, /\.setContentTitle\(if \(screenShown\) "Session" else name\.ifBlank \{ "Session" \}\)/);
  assert.match(source, /\.setContentText\(if \(screenShown\) null else who\.ifBlank \{ "Session" \}\)/);
  // No other line of its notices has a name in it.
  const lines = source.split('\n').filter((line) => /\.set(?:Content(?:Title|Text)|SubText|Ticker|Style|LargeIcon)\(/.test(line));
  assert.equal(lines.length, 4);
  assert.equal(lines.filter((line) => /\b(?:name|who)\b/.test(line)).every((line) => line.includes('screenShown')), true);
  // The word is the one the screen's own part sets, and takes back.
  const share = read('modules/erevos-device/android/src/main/java/expo/modules/erevosdevice/ScreenShare.kt');
  assert.match(share, /const val SHARING = "erevos\.sharing"/);
  assert.match(share, /System\.setProperty\(SHARING, "1"\)/);
  assert.match(share, /System\.clearProperty\(SHARING\)/);
});

test('an XMPP or an older Matrix call shows no screen and takes none, even when told of one', async () => {
  const base = fakeRtc();
  let opened = 0;
  const screen = { can: () => true, open: async (): Promise<OpenScreen | null> => ((opened += 1), { track: new FakeTrack('video'), close: () => undefined }), covered: () => false, arrow: () => true, point: () => assert.fail('pointed') };
  const rtc: Rtc = { ...base.rtc, screen };
  const sent: CallSignal[] = [];
  // As lib/xmpp-calls.ts and lib/matrix-voip.ts start theirs, through lib/calls.ts: with no `frames`.
  const call = Call.start({ peer: 'xmpp:ann@example.org', video: true, relay: null, open: [], rtc, frames: false, events: { onChange: () => undefined, send: async (signal) => void sent.push(signal) } });
  await settle();
  // Not said in the offer, so theirs shows none here.
  assert.equal('scr' in sent[0]!, false);
  // Whatever their side says it takes.
  call.receive({ id: call.id, kind: 'answer', sdp: 'v=0\r\nanswer', scr: true });
  await settle();
  base.connections[0].connect(new FakeStream([new FakeTrack('audio'), new FakeTrack('video')]));
  await settle();
  assert.equal(call.state, 'connected');
  assert.deepEqual([call.canShareScreen, call.screenTooOld], [false, false]);
  await call.shareScreen();
  assert.deepEqual([opened, call.sharing], [0, 'no']);
  for (const file of ['lib/xmpp-calls.ts', 'lib/matrix-voip.ts']) assert.doesNotMatch(code(read(file)), /\bframes:/, file);
});

test('the words say Erevos+ of this app, and Erevos of the other person’s', async () => {
  const flags = globalThis as { __EREVOS_PLAIN_NAMES__?: boolean };
  const was = flags.__EREVOS_PLAIN_NAMES__;
  const names = (text: string) => text.match(/Erevos(?:\+| Lite)?/g) ?? [];
  const news = [NEXT, ...VERSIONS].flatMap((v) => v.forYou).filter((text) => text.startsWith('**Show your screen in a call**'));
  assert.equal(news.length, 1);
  try {
    flags.__EREVOS_PLAIN_NAMES__ = false;
    for (const lang of ['de', 'el', 'en', 'es', 'fr', 'it', 'pt', 'sh'] as const) {
      await setLang(lang);
      for (const theirs of ['The Erevos of {name} is too old to show your screen there. Once it is updated, this works.', 'In Erevos now', 'Chats are never seen. The picture comes back once Erevos is left there.']) {
        assert.doesNotMatch(tFor('plus', theirs), /Erevos\+/, `${lang} ${theirs}`);
        assert.doesNotMatch(tFor('lite', theirs), /Erevos Lite/, `${lang} ${theirs}`);
      }
      // A call with Erevos, whichever theirs is, and outside this app.
      const said = names(tFor('plus', news[0]!));
      if (!['de', 'sh'].includes(lang)) assert.deepEqual(said, ['Erevos', 'Erevos+'], lang);
      // The guide: this app is out of the picture and covers its chats, the arrow is asked for on theirs.
      const items = read(`guide/${lang}.ts`).split(/\n(?=- )/);
      const at = items.findIndex((item) => /Sailfish\s+OS/.test(item) && /\{\+[^}]*Telegram, Signal, Session, XMPP[^}]*Matrix[^}]*\}/.test(item));
      assert.ok(at > 0, lang);
      const [screen, arrow] = [guideNamed(items[at]!, 'plus'), guideNamed(items[at + 1]!, 'plus')];
      assert.equal(names(screen).filter((n) => n === 'Erevos').length, lang === 'sh' ? 2 : 1, `${lang} ${screen}`);
      assert.deepEqual(names(arrow), ['Erevos', 'Erevos'], lang);
    }
  } finally {
    await setLang('en');
    flags.__EREVOS_PLAIN_NAMES__ = was;
  }
});
