// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+ and the DNS road that opens by itself (lib/road-auto.ts): Telegram, Signal, Session and
// Messenger keep the way they had before it (lib/account-door.ts doorBeforeRoad), and their calls
// go straight unasked only where the person set no VPN (roadInsteadOfNone); with a VPN of theirs
// set, the door is shut and calls are asked as with any VPN on.
// Run with: npm run check
/// <reference types="node" />
import assert from 'node:assert/strict';
import { test } from 'node:test';

import './secure-memory';
import { store } from './secure-memory';
import { roadInsteadOfNone, vpnDoor } from '../lib/account-door';
import { setCore } from '../lib/core';
import { setThroughTor } from '../lib/relay';
import { BLOCKED_AFTER_MS } from '../lib/road-auto';
import { reachAnew, serverLooked } from '../lib/road-reach';
import { applyVpn, NO_VPN, roadOpen, roadWeigh, setRoadAuto } from '../lib/vpn';
import { setVpnNow, vpnNow } from '../lib/vpn-now';
import { setCurrentSpace } from '../lock/keys';

const tick = () => new Promise((done) => setTimeout(done, 20));

// What the person set, as kept, while the road that opened by itself still runs; the VPN's change
// is told (as a start or a stop of it would), so what is kept is read again.
async function personSets(setting: Record<string, unknown> | null): Promise<void> {
  if (setting) store.set('erevos.vpn', JSON.stringify(setting));
  else store.delete('erevos.vpn');
  const was = vpnNow();
  setVpnNow({ ...was, state: was.state === 'down' ? 'starting' : 'down' });
  setVpnNow(was);
  await tick();
}

test('the road that opened by itself: the door before it, and calls unasked only with no VPN of theirs set', async () => {
  const fake = {
    vpnStart: async () => undefined,
    vpnStop: async () => undefined,
    vpnStatus: async () => JSON.stringify({ on: true, up: false }),
    vpnAgain: async () => undefined,
    vpnSeen: async () => '',
  };
  setCore(fake as unknown as Parameters<typeof setCore>[0]);
  try {
    setCurrentSpace(0, new Uint8Array(32));
    setThroughTor('off');
    reachAnew();
    // The road opens by itself only once the person said it may.
    await setRoadAuto(true);
    const now = Date.now();
    serverLooked(false, now - BLOCKED_AFTER_MS - 1000);
    serverLooked(false, now - 1000);
    await roadWeigh();
    assert.ok(roadOpen());
    await tick();
    // No VPN of theirs: straight, as before the road, and their calls are not asked about it.
    assert.equal(await vpnDoor('telegram-a'), null);
    assert.equal(await vpnDoor('messenger', true), null);
    assert.equal(roadInsteadOfNone(), true);
    // A VPN of theirs that is not running (here a computer's HTTPS proxy): shut, never straight,
    // and calls asked as with any VPN on.
    await personSets({ on: true, kind: 'https', host: 'proxy.example.org', port: 443, never: false });
    assert.equal(roadInsteadOfNone(), false);
    const https = await vpnDoor('telegram-a');
    assert.equal(https?.shut, true);
    assert.equal(https?.port, 1);
    // A SOCKS5 proxy of theirs: that proxy as it is; Messenger takes one on this device only.
    await personSets({ on: true, kind: 'socks5', host: 'proxy.example.org', port: 1080, user: 'me', pass: 'a b', never: false });
    assert.equal(roadInsteadOfNone(), false);
    const socks = await vpnDoor('telegram-a');
    assert.equal(socks?.url, 'socks5h://me:a%20b@proxy.example.org:1080');
    assert.equal(socks?.shut, false);
    const elsewhere = await vpnDoor('messenger', true);
    assert.equal(elsewhere?.shut, true);
    assert.equal(elsewhere?.refused, true);
    await personSets({ on: true, kind: 'socks5', host: '127.0.0.1', port: 9050, never: false });
    assert.equal((await vpnDoor('messenger', true))?.url, 'socks5h://127.0.0.1:9050');
    // Both kept, and WireGuard is the one in use (#272): the proxy beside it is no way of theirs, shut.
    const key = Buffer.alloc(32, 7).toString('base64');
    const conf = `[Interface]\nPrivateKey = ${key}\nAddress = 10.2.0.2/32\n[Peer]\nPublicKey = ${key}\nAllowedIPs = 0.0.0.0/0\nEndpoint = vpn.example.org:51820\n`;
    const both = { on: true, conf, name: 'vpn.conf', proxy: 'socks5', host: '127.0.0.1', port: 9050, never: false };
    await personSets({ ...both, kind: 'wire' });
    assert.equal(roadInsteadOfNone(), false);
    assert.equal((await vpnDoor('telegram-a'))?.shut, true);
    assert.equal((await vpnDoor('messenger', true))?.shut, true);
    // The other way round the proxy runs, and is their way.
    await personSets({ ...both, kind: 'socks5' });
    assert.equal((await vpnDoor('telegram-a'))?.url, 'socks5h://127.0.0.1:9050');
    // Set but turned off: straight again, as before the road, and unasked.
    await personSets({ on: false, kind: 'socks5', host: '127.0.0.1', port: 9050, never: false });
    assert.equal(await vpnDoor('telegram-a'), null);
    assert.equal(roadInsteadOfNone(), true);
  } finally {
    store.delete('erevos.vpn');
    await applyVpn(NO_VPN).catch(() => undefined);
    setThroughTor('off');
    setCurrentSpace(null);
    reachAnew();
    setCore(null);
  }
  // Closed: no road, so nothing goes unasked by it.
  assert.equal(roadOpen(), false);
  assert.equal(roadInsteadOfNone(), false);
});
