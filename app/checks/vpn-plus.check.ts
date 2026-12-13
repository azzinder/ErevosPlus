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
const KEY = 'Telegram, Signal, Session and Messenger, Facebook with it, go through the VPN too; an account of theirs set to go through Tor goes by Tor, and Tor itself goes through the VPN. Calls on Signal go through it as well, by the call servers of Signal alone; those on Telegram and Session stay off while it is on.';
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
  // Their calls stay off while the VPN is on: callsOff counts it (lib/modes.ts).
  assert.match(read('lib/modes.ts'), /vpnOn\(\)/);
});

test('#218 the VPN page says so while one of them is on', () => {
  const note = read('components/vpn-plus-note.tsx');
  assert.match(note, /VPN_NETWORKS: readonly Module\[\] = \['telegram', 'signal', 'session', 'messenger'\]/);
  assert.match(note, /if \(!VPN_NETWORKS\.some\(\(m\) => moduleOn\(m\)\)\) return null;/);
  assert.ok(note.includes(`t('${KEY}')`));
  // On a computer it says what a proxy there carries.
  assert.ok(note.includes(`SHELL === 'electron'\n        ? t('${MORE[3]}')`));
  const page = read('app/vpn.tsx');
  assert.match(page, /import \{ VpnPlusNote \} from '\.\.\/components\/vpn-plus-note';/);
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
  assert.match(msg, /engines\.setCallsOff\?\.\(callsOff\(\)\);\n\s*engines\.setSignalCallsVpn\?\.\(vpnOn\(\) && !signalCallsOff\(\)\);/);
  // A call on ends when the VPN starts, stops or starts anew.
  assert.match(msg, /if \(\(off \|\| vpnAnew\) && signalCall && signalCall\.stage !== 'ended'\)/);
  assert.doesNotMatch(read('components/msg-chat.tsx'), /\bcallsOff\(\)/);
  // Telegram and Session stay off with the VPN.
  assert.match(read('lib/telegram-store.ts'), /\(\) => \(callsOff\(\) \? callsOffNote\(\) : null\)/);
  assert.match(msg, /export async function sessionCall[\s\S]{0,200}if \(callsOff\(\)\) throw/);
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
