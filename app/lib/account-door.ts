// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+: the way out of an account of another network whose own engine reaches its servers by
// itself (Telegram's TDLib, Signal's and Session's engines, Messenger's in Go, Facebook's page),
// one rule for all of them (#218):
//
// - Through Tor when its Tor choice says so (lib/account-tor.ts accountTorDoor): Tor wins, as for
//   Erevos's own messages, and Tor reaches its own network straight.
// - Else through the app's VPN (lib/vpn.ts vpnSocks) while it is on: the VPN's door on this phone
//   speaks SOCKS5, as Tor's does, so each engine takes it the way it takes Tor's. The door's port
//   and password change with every start of the VPN, so the engines are given it again then.
// - When the VPN is wanted but not running (held by «Never without the VPN», or this build cannot
//   run it), the door is shut: a port nobody answers, so the engine sends nothing rather than
//   going straight.
// - Else straight, as before.
// - The DNS road that opened by itself (lib/road-auto.ts) is not theirs: it opens because Erevos's
//   server and Nostr are not reached, while these networks often still are. While it is open, each
//   engine keeps the way it had before: straight with no VPN set, a SOCKS5 proxy of the person's as
//   it is, a shut door for a VPN of theirs that is not running. Their calls too, where the person
//   set no VPN (roadInsteadOfNone): they went straight before the road, so nothing asks to call
//   around the VPN then (lib/call-around-road.ts) and Signal's do not go through it
//   (lib/messenger-store.ts signalViaVpn). With a VPN of theirs set, calls stay as with any VPN on:
//   asked each time, never straight unasked. A road the person chose on the VPN screen is a VPN of
//   theirs like any other, and carries them.

import { accountTorDoor, type AccountTor } from './account-tor';
import { loadVpn, roadOpen, vpnSocks } from './vpn';
import { onVpnNow } from './vpn-now';
import { t } from './i18n';

export type AccountDoor = {
  url: string; host: string; port: number; user: string; password: string; vpn: boolean; shut: boolean;
  /** The VPN runs but its door is not one this engine can take (a computer's HTTPS proxy, or one elsewhere): shut, and the network says why (vpnRefusedText). */
  refused: boolean;
};

// The VPN's door when it is wanted but cannot be had: nothing listens on port 1, so nothing goes.
const SHUT = (name: string, refused = false): AccountDoor => ({ url: `socks5h://${name}:shut@127.0.0.1:1`, host: '127.0.0.1', port: 1, user: name, password: 'shut', vpn: true, shut: true, refused });

/** Said by a network whose engine cannot take the VPN's door here (refused): it waits while the VPN is on. */
export function vpnRefusedText(network: string, localOnly = false): string {
  return localOnly
    ? t('{network} waits while the VPN is on: it can go only through a SOCKS5 proxy on this computer.', { network })
    : t('{network} waits while the VPN is on: it can go only through a SOCKS5 proxy.', { network });
}

/**
 * The door an account's engine goes through (Tor's, the VPN's, or a shut one), or null for straight.
 * Throws as accountTorDoor does when the account must go only through Tor and Tor cannot be had.
 * `localOnly`: the engine takes a door on this device only (Messenger's), so a proxy elsewhere is shut for it.
 */
export async function accountDoor(choice: AccountTor, name: string, files = false, localOnly = false): Promise<AccountDoor | null> {
  const tor = await accountTorDoor(choice, name, files);
  if (tor) return { ...tor, vpn: false, shut: false, refused: false };
  return vpnDoor(name, localOnly);
}

/** The VPN's door alone, for an engine with no Tor choice: null while the VPN is off. */
export async function vpnDoor(name: string, localOnly = false): Promise<AccountDoor | null> {
  watchOwnVpn();
  if (roadOpen()) return doorBeforeRoad(name, localOnly);
  let door: Awaited<ReturnType<typeof vpnSocks>>;
  try {
    door = await vpnSocks(name);
  } catch {
    // An answer that cannot be read is a shut door, never straight.
    return SHUT(name);
  }
  if (!door) return null;
  if (door.shut) return SHUT(name);
  // Every engine here speaks SOCKS5 only: a computer's HTTPS proxy cannot carry it.
  if (door.kind !== 'socks5' || (localOnly && door.host !== '127.0.0.1' && door.host !== 'localhost')) return SHUT(name, true);
  return { url: door.url, host: door.host, port: door.port, user: door.user, password: door.password, vpn: true, shut: false, refused: false };
}

/**
 * While the DNS road that opened by itself runs: the door an engine had before it opened, from what
 * the person set. None set: straight. A SOCKS5 proxy: that proxy (on this device only, for
 * `localOnly`). Anything else (WireGuard, an HTTPS proxy) is not running now: shut, never straight.
 */
async function doorBeforeRoad(name: string, localOnly: boolean): Promise<AccountDoor | null> {
  let chosen: Awaited<ReturnType<typeof loadVpn>>;
  try {
    chosen = await loadVpn();
  } catch {
    return SHUT(name);
  }
  if (!chosen.on) return null;
  if (chosen.kind !== 'socks5' || !chosen.host || !chosen.port) return SHUT(name, chosen.kind === 'https');
  if (localOnly && chosen.host !== '127.0.0.1' && chosen.host !== 'localhost') return SHUT(name, true);
  const at = chosen.host.includes(':') ? `[${chosen.host}]` : chosen.host;
  const who = chosen.user || chosen.pass ? `${encodeURIComponent(chosen.user)}:${encodeURIComponent(chosen.pass)}@` : '';
  return { url: `socks5h://${who}${at}:${chosen.port}`, host: chosen.host, port: chosen.port, user: chosen.user, password: chosen.pass, vpn: true, shut: false, refused: false };
}

// Whether the person has a VPN of their own set (on), for the calls' checks, which cannot wait:
// read from the first door asked for or the first check (as each engine starts, long before any
// road), again whenever the VPN changes, and taken as set until read, so no call goes straight
// unasked before then. Nothing hooks in as this module loads (checks/startup-hooks.check.ts).
let ownVpnSet = true;
let watching = false;
function readOwnVpn(): void {
  void loadVpn().then(
    (chosen) => void (ownVpnSet = chosen.on),
    () => void (ownVpnSet = true),
  );
}
function watchOwnVpn(): void {
  if (watching) return;
  watching = true;
  onVpnNow(readOwnVpn);
  readOwnVpn();
}

/**
 * Whether the DNS road that opened by itself runs where the person set no VPN: these networks then
 * go straight, as they did before it, and so do their calls, with nothing to ask.
 */
export function roadInsteadOfNone(): boolean {
  watchOwnVpn();
  return roadOpen() && !ownVpnSet;
}
