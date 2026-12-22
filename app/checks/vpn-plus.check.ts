// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+ and the app's VPN (#218, step B): Telegram, Signal, Session and Messenger (Facebook with
// it) go through the VPN's SOCKS5 door (lib/vpn.ts vpnSocks), or by Tor, which itself goes through the VPN;
// a door wanted but not had is shut, never straight; the VPN page and the guide say so.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';

const read = (f: string) => readFileSync(new URL(`../${f}`, import.meta.url), 'utf8');
const KEY = 'Telegram, Signal, Session and Messenger, Facebook with it, go through the VPN too; an account of theirs set to go through Tor goes by Tor, and Tor itself goes through the VPN. Calls on Signal go through it as well, by the call servers of Signal alone; those on Telegram and Session do not, and ask first, each time, whether to call or answer without the VPN.';
const DESK = 'On a computer, Session waits while the VPN is on: it cannot go through it yet.';
const LANGS = ['de', 'el', 'es', 'fr', 'it', 'pt', 'sh'];
const MORE = [
  '{network} waits while the VPN is on: it can go only through a SOCKS5 proxy.',
  '{network} waits while the VPN is on: it can go only through a SOCKS5 proxy on this computer.',
  'This phone cannot show this page through the VPN, and with the VPN on it is never shown straight. Turn the VPN off to open it.',
  'On this computer, Telegram, Signal and Messenger go through the proxy only if it is SOCKS5, Messenger only if it is on this computer, and Session waits while it is on: otherwise they wait and say why. Their calls stay off.',
];

test('#218 one door for the engines: Tor as chosen, else the VPN, a shut door when it cannot be had', () => {
  const door = read('lib/account-door.ts');
  assert.match(door, /const tor = await accountTorDoor\(choice, name, files\);\n  if \(tor\) return/);
  assert.match(door, /return vpnDoor\(name, localOnly\);/);
  // An answer that cannot be read is shut, never straight.
  assert.match(door, /\} catch \{\n[^\n]*\n    return SHUT\(name\);\n  \}/);
  assert.match(door, /if \(door\.shut\) return SHUT\(name\);/);
  // A computer's HTTPS proxy, or one elsewhere for Messenger: shut, and refused so the network says why.
  assert.match(door, /if \(door\.kind !== 'socks5' \|\| \(localOnly && door\.host !== '127\.0\.0\.1' && door\.host !== 'localhost'\)\) return SHUT\(name, true\);/);
  assert.match(door, /127\.0\.0\.1:1`, host: '127\.0\.0\.1', port: 1,/);
  // The password is the door's token: never written to the debug log.
  assert.doesNotMatch(door, /note\(|debug-log/);
});

test('#218 Telegram, Signal, Session, Messenger and Facebook take the door, and again as the VPN changes', () => {
  const tg = read('lib/telegram-store.ts');
  assert.match(tg, /door = accountNeverStraight\(choice\) \? NOWHERE : await vpnDoor\(/);
  assert.match(tg, /else door = await accountDoor\(choice, /);
  assert.doesNotMatch(tg, /accountTorDoor\(/);
  assert.match(tg, /onVpnNow\(\(\) => again\(true\)\);/);
  assert.match(tg, /refusedByVpn\.set\(it, door\?\.refused === true\);/);
  assert.match(tg, /if \(refusedByVpn\.get\(it\)\) throw new Error\(REFUSED\(\)\);/);
  assert.equal(tg.match(/it\.problem === REFUSED\(\)\) it\.problem = ''/g)?.length, 2);
  const msg = read('lib/messenger-store.ts');
  assert.doesNotMatch(msg, /accountTorDoor\(/);
  assert.equal(msg.match(/await accountDoor\(msgTorNow\(/g)?.length, 3, 'sign-in page, Messenger case, Facebook');
  assert.match(msg, /door = await accountDoor\(choice, service, true, service === 'messenger'\);/);
  assert.match(msg, /if \(door\?\.refused\) throw new Error\(vpnRefusedText\(SERVICE_NAMES\[service\], service === 'messenger'\)\);/);
  // A web view that cannot take the VPN's door says the VPN, not Tor.
  assert.equal(msg.match(/door\??\.vpn \? noWebThroughVpn\(\)/g)?.length, 3);
  assert.match(msg, /const closed = torOnly \|\| \(door\?\.vpn === true && vpnNow\(\)\.never\);/);
  assert.match(msg, /setProxy', \{ url: door\?\.url \?\? '', required: closed \}/);
  assert.match(msg, /if \(service === 'session' && door\?\.vpn && SHELL === 'electron'\) \{\n[^\n]*\n    await msgCall\('session', 'setProxy', \{ url: '', required: true \}\);/);
  assert.ok(msg.includes(`t('${DESK}')`));
  assert.match(msg, /onVpnNow\(again\);/);
  // Their calls are asked each time while the VPN is on (callsAroundVpn), none in INVISIBLE (callsNone, lib/modes.ts).
  assert.match(read('lib/modes.ts'), /export function callsAroundVpn\(\): boolean \{\n  return vpnOn\(\) && !vpnNow\(\)\.never && !throughTor\(\);/);
});

test('#218 the VPN page says so while one of them is on', () => {
  const note = read('components/vpn-plus-note.tsx');
  assert.match(note, /VPN_NETWORKS: readonly Module\[\] = \['telegram', 'signal', 'session', 'messenger'\]/);
  assert.match(note, /if \(!VPN_NETWORKS\.some\(\(m\) => moduleOn\(m\)\)\) return null;/);
  assert.ok(note.includes(`t('${KEY}')`));
  // On a computer it says what a proxy there carries.
  assert.ok(note.includes(`SHELL === 'electron'\n        ? t('${MORE[3]}')`));
  const page = read('app/vpn.tsx');
  assert.match(page, /import \{ VpnPlusNote, VpnPlusQuantum \} from '\.\.\/components\/vpn-plus-note';/);
  const card = page.slice(page.indexOf("t('What goes through the VPN')"), page.indexOf("t('Phones nearby, your own devices"));
  assert.match(card, /<VpnPlusNote \/>/);
  for (const lang of LANGS) {
    const texts = read(`i18n/${lang}/msg.ts`);
    assert.ok(texts.includes(JSON.stringify(KEY)), lang);
    assert.ok(texts.includes(JSON.stringify(DESK)), lang);
    for (const key of MORE) assert.ok(texts.includes(JSON.stringify(key)), `${lang}: ${key}`);
    assert.doesNotMatch(texts, /do not go through the VPN yet/, lang);
  }
});

test('#218 the guide says it in every language, for Erevos+ alone', () => {
  for (const lang of ['en', ...LANGS]) {
    const guide = read(`guide/${lang}.ts`);
    const vpn = guide.slice(guide.indexOf('{#vpn}'), guide.indexOf('{#tor}'));
    assert.match(vpn, /\{\+ [^{}]*Telegram, [^{}]*Signal, [^{}]*Session [^{}]*Messenger[^{}]*Facebook[^{}]*Tor[^{}]*SOCKS5[^{}]*\}/, lang);
  }
});

test('#218 Signal calls through the VPN: only relays lent through it, RingRTC hiding the address, never straight', () => {
  const kt = read('modules/erevos-messenger/android/src/full/java/expo/modules/erevosmessenger/SignalCalls.kt');
  // With the VPN on, RingRTC waits for the app's relays; none, or none in 15 s, drops the call.
  assert.match(kt, /if \(!relaysByApp\) \{\n\s*later\("proceed", id, relays, true\)/);
  assert.match(kt, /if \(!told\) proceedWith\(id, "\[\]"\)\n\s*else waiter\.schedule\(\{ proceedWith\(id, "\[\]"\) \}, RELAYS_WAIT_MS/);
  assert.match(kt, /if \(none\) later\("drop", id\) else later\("proceed", id, relays, true\)/);
  assert.match(kt, /if \(!synchronized\(asked\) \{ asked\.remove\(id\) \}\) return/);
  // hideIp (the last true) makes RingRTC gather relay candidates alone (Engine.java proceed).
  assert.match(read('modules/erevos-messenger/android/src/ringrtc/java/expo/modules/erevosmessenger/ringrtc/Engine.java'), /public void proceed\(String id, String relays, boolean hideIp\)/);
  const msg = read('lib/messenger-store.ts');
  assert.match(msg, /return callsOffHere\(signalVpnCan\(\)\);/);
  assert.match(msg, /const relays = signalCallsOff\(\) \? \[\] : await signalRelaysThroughVpn\(event\.relays\)\.catch\(\(\) => \[\]\);/);
  // Only relays the VPN lent (lib/vpn.ts callRelayThroughVpn: ports on this phone).
  assert.match(msg, /if \(lent\?\.vpn\) out\.push/);
  assert.match(msg, /engines\.setCallsOff\?\.\(callsNone\(\)\);\n(?:\s*\/\/[^\n]*\n)?\s*engines\.setSessionAroundVpn\?\.\(callsAroundVpn\(\) && !roadInsteadOfNone\(\)\);\n\s*const via = signalViaVpn\(\);\n\s*if \(remember\) signalWasVia = via;\n\s*engines\.setSignalCallsVpn\?\.\(via\);/);
  // «Never without the VPN»: none around it, while Signal's through it go on (his 12-14).
  assert.match(msg, /export function signalCallsNone\(\): boolean \{\n\s*return callsNone\(\) && signalCallsOff\(\);/);
  assert.match(msg, /onVpnNow\(\(\) => \{\n\s*if \(native\) tellCallsOff\(native, false\);\n\s*if \(signalCallsNone\(\) && signalCall && signalCall\.stage !== 'ended'\)/);
  // The module turns Signal's on again after setCallsOff where they go through the VPN.
  assert.match(read('modules/erevos-messenger/android/src/full/java/expo/modules/erevosmessenger/ErevosMessengerModule.kt'), /SignalCalls\.relaysByApp = on\n\s*if \(on\) SignalCalls\.callsOff = false/);
  assert.match(msg, /const signalViaVpn = \(\): boolean => vpnOn\(\) && !signalCallsOff\(\) && !roadInsteadOfNone\(\);/);
  // A call that went through the VPN ends when it stops or starts anew; one around it goes on.
  assert.match(msg, /const via = signalWasVia;\n\s*if \(native\) tellCallsOff\(native\);/);
  assert.match(msg, /if \(\(signalCallsNone\(\) \|\| \(vpnAnew && via\)\) && signalCall && signalCall\.stage !== 'ended'\)/);
  assert.doesNotMatch(read('components/msg-chat.tsx'), /\bcallsOff\(\)|signalCallsOff\(\)/);
});

test('VPN on: Telegram, Signal (where not through it) and Session calls are asked each time, made and answered around it only so', () => {
  const ask = /const around = (callsAroundVpn|signalAroundVpn)\(\);\n\s*if \(around && !\(await askAroundVpn(Here)?\((true)?\)\)\) return;/;
  // Called: asked after the address gate and the permissions, and the lib told it was asked.
  for (const f of ['app/telegram-chat.tsx', 'app/telegram-info.tsx']) {
    const s = read(f);
    assert.match(s, /if \(callsNone\(\)\) throw new Error\(callsOffNote\(\)\);/, f);
    assert.match(s, ask, f);
    assert.match(s, /await telegramCall\(userId, where, video, around\);/, f);
    assert.doesNotMatch(s, /\bcallsOff\(\)/, f);
  }
  const chat = read('components/msg-chat.tsx');
  assert.match(chat, /if \(signalCallsNone\(\)\) throw new Error\(callsOffNote\(\)\);/);
  assert.match(chat, ask);
  assert.match(chat, /await signalCallStart\(key, video, around\);/);
  const session = read('components/session-more.tsx');
  assert.match(session, /if \(callsNone\(\)\) throw new Error\(callsOffNote\(\)\);/);
  assert.match(session, ask);
  assert.match(session, /sessionCall\(chatKey, name, video, around\)/);
  // Answered: it rings, and is asked on answer; Cancel leaves it ringing.
  const tgAnswer = read('components/telegram-call.tsx');
  assert.match(tgAnswer, /const around = callsAroundVpn\(\);\n\s*if \(around && !\(await askAroundVpnHere\(true\)\)\) return;\n\s*await telegramAnswer\(call\.id, where, camera, around\);/);
  const sgAnswer = read('components/signal-call.tsx');
  assert.match(sgAnswer, /const around = signalAroundVpn\(\);\n\s*if \(around && !\(await askAroundVpn\(true\)\)\) return;\n\s*return signalAnswer\(camera, around\);/);
  // The libs refuse a call around the VPN not asked; INVISIBLE refuses all, and only it ends a call on.
  const store = read('lib/telegram-store.ts');
  assert.match(store, /\(around\) => \(callsNone\(\) \|\| \(callsAroundVpn\(\) && !around\) \? callsOffNote\(\) : null\)/);
  assert.match(store, /if \(wayChanged && callsNone\(\) && !it\.stopped\) void it\.calls\.endAll\(\)/);
  const calls = read('lib/telegram-calls.ts');
  assert.match(calls, /call\.stage === 'ringing' && this\.off\(true\) !== null/);
  assert.match(calls, /async call\(userId: number, video = false, around = false\): Promise<void> \{\n\s*const off = this\.off\(around\);/);
  assert.match(calls, /async answer\(id: number, camera = false, around = false\): Promise<void> \{\n\s*const off = this\.off\(around\);/);
  const msg = read('lib/messenger-store.ts');
  assert.match(msg, /export function signalAroundVpn\(\): boolean \{\n\s*return callsAroundVpn\(\) && signalCallsOff\(\) && !roadInsteadOfNone\(\);/);
  assert.equal(msg.match(/if \(signalCallsNone\(\) \|\| \(signalAroundVpn\(\) && !around\)\) throw new Error\(callsOffNote\(\)\);/g)?.length, 2);
  assert.match(msg, /if \(callsNone\(\) \|\| \(callsAroundVpn\(\) && !around\)\) throw new Error\(callsOffNote\(\)\);\n\s*await open\(\);\n\s*native\.setCallTexts/);
  assert.match(msg, /next\.stage === 'ringing' && !next\.outgoing && signalCallsNone\(\)\)/);
  assert.doesNotMatch(msg, /\bcallsOff\(\)/);
  // Session's own screen asks before answering (its words from the app), and only INVISIBLE ends a call there.
  const act = read('../messenger/android/app/src/main/java/eu/erevos/messenger/calls/SessionCallActivity.kt');
  assert.match(act, /button\(SessionCalls\.text\("answer"\), Color\.rgb\(40, 160, 80\)\) \{ answerAsked\(\) \}/);
  assert.match(act, /if \(!SessionCalls\.aroundVpn\) \{\n\s*if \(askFor\(false\)\) SessionCalls\.accept\(\)\n\s*return\n\s*\}/);
  assert.match(act, /setNegativeButton\(SessionCalls\.text\("cancel"\), null\)/);
  assert.match(act, /setPositiveButton\(SessionCalls\.text\("answerAround"\)\) \{ _, _ ->\n\s*if \(SessionCalls\.state == SessionCalls\.State\.INCOMING && askFor\(false\)\) SessionCalls\.accept\(\)/);
  const words = read('lib/session-calls.ts');
  for (const k of ['aroundTitle', 'aroundNote', 'cancel', 'answerAround']) {
    assert.match(read('../messenger/android/app/src/main/java/eu/erevos/messenger/calls/SessionCalls.kt'), new RegExp(`"${k}" to "`), k);
    assert.match(words, new RegExp(`\\b${k}: `), k);
  }
  // The question closes with the screen (a call can end under it).
  assert.match(act, /override fun onDestroy\(\) \{\n\s*aroundAsk\?\.dismiss\(\)/);
  // The words come without lib/call-around-vpn.ts, which brings in the alert (React Native): the engines' store stays plain.
  assert.doesNotMatch(words, /from '\.\/call-around-vpn'/);
  assert.doesNotMatch(read('lib/messenger-store.ts'), /from '\.\/call-around-vpn'/);
  assert.match(read('modules/erevos-messenger/android/src/full/java/expo/modules/erevosmessenger/ErevosMessengerModule.kt'), /Function\("setSessionAroundVpn"\) \{ on: Boolean -> SessionCalls\.aroundVpn = on \}/);
});

test('the DNS road that opened by itself: Telegram, Signal, Session and Messenger keep the way they had before it', () => {
  const door = read('lib/account-door.ts');
  // While it runs, the door is the one before it, from what the person set; else as always.
  assert.match(door, /export async function vpnDoor\(name: string, localOnly = false\): Promise<AccountDoor \| null> \{\n\s*watchOwnVpn\(\);\n\s*if \(roadOpen\(\)\) return doorBeforeRoad\(name, localOnly\);/);
  const before = door.slice(door.indexOf('async function doorBeforeRoad'));
  // Nothing set: straight; a SOCKS5 proxy of theirs: that one (on this device only, for localOnly); anything else not running: shut, never straight.
  assert.match(before, /if \(!chosen\.on\) return null;/);
  assert.match(before, /if \(chosen\.kind !== 'socks5' \|\| !chosen\.host \|\| !chosen\.port\) return SHUT\(name, chosen\.kind === 'https'\);/);
  assert.match(before, /if \(localOnly && chosen\.host !== '127\.0\.0\.1' && chosen\.host !== 'localhost'\) return SHUT\(name, true\);/);
  assert.match(before, /\} catch \{\n\s*return SHUT\(name\);\n\s*\}/);
  // Only the road that opened by itself: one the person chose is a VPN of theirs (roadOpen is that road alone).
  assert.match(read('lib/vpn.ts'), /export const roadOpen = \(\): boolean => road !== null;/);
  // Their calls, where the person set no VPN: nothing asked, Signal's not through the road, Session's
  // screen not asking. With a VPN of theirs set, asked as with any VPN on (checks/road-plus.check.ts).
  assert.match(door, /export function roadInsteadOfNone\(\): boolean \{\n\s*watchOwnVpn\(\);\n\s*return roadOpen\(\) && !ownVpnSet;/);
  assert.match(door, /let ownVpnSet = true;/);
  assert.match(door, /\(chosen\) => void \(ownVpnSet = chosen\.on\),\n\s*\(\) => void \(ownVpnSet = true\),/);
  assert.match(door, /if \(watching\) return;\n\s*watching = true;\n\s*onVpnNow\(readOwnVpn\);\n\s*readOwnVpn\(\);/);
  const here = read('lib/call-around-road.ts');
  assert.match(here, /return roadInsteadOfNone\(\) \? Promise\.resolve\(true\) : askAroundVpn\(answer\);/);
  for (const f of ['app/telegram-chat.tsx', 'app/telegram-info.tsx', 'components/telegram-call.tsx', 'components/session-more.tsx']) {
    assert.match(read(f), /await askAroundVpnHere\(/, f);
    assert.doesNotMatch(read(f), /await askAroundVpn\(/, f);
  }
  // The engines' stores stay plain: neither the door nor the stores bring in the question.
  for (const f of ['lib/account-door.ts', 'lib/messenger-store.ts', 'lib/telegram-store.ts']) assert.doesNotMatch(read(f), /from '\.\/call-around-(vpn|road)'/, f);
  // The guide says so, for Erevos+ alone, after the road's own words in every language (the last of them say that it asks first).
  for (const lang of ['en', ...LANGS]) {
    const guide = read(`guide/${lang}.ts`);
    const vpn = guide.slice(guide.indexOf('{#vpn}'), guide.indexOf('{#tor}'));
    assert.match(vpn, /\*\*[^{}*]{0,400}\{\+ [^{}]{0,20}Telegram, [^{}]{0,10}Signal, [^{}]{0,10}Session [^{}]{0,10}Messenger[^{}]{20,140}\}\n- /, lang);
  }
});

test('#218 Signal relays over TLS are named by their host, so the VPN checks the right certificate', async () => {
  const { turnPlace } = await import('../lib/vpn');
  const at = turnPlace('turns:1.2.3.4:443?transport=tcp');
  assert.ok(at?.secure);
  const named = (url: string, hostname: string) => {
    const a = turnPlace(url);
    return a && a.secure && hostname && /^[\d.]+$|:/.test(a.host) ? `turns:${hostname}:${a.port}?transport=tcp` : url;
  };
  assert.equal(named('turns:1.2.3.4:443?transport=tcp', 'turn.signal.org'), 'turns:turn.signal.org:443?transport=tcp');
  assert.equal(named('turn:1.2.3.4:3478?transport=tcp', 'turn.signal.org'), 'turn:1.2.3.4:3478?transport=tcp');
  assert.match(read('lib/messenger-store.ts'), /return at && at\.secure && hostname && \/\^\[\\d\.\]\+\$\|:\/\.test\(at\.host\) \? `turns:\$\{hostname\}:\$\{at\.port\}\?transport=tcp` : url;/);
});
