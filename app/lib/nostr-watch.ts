// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { loadNostrDm } from '../lock/nostr-dm-data';
import { accountNeverStraight, accountTorOf } from './account-tor';
import { canNostrChat } from './core';
import { moduleOn } from './modules';
import { OLD_DM_KIND, readRelays, type NostrDmState } from './nostr-dm';
import { nostrDmOf, onNostrDmChange } from './nostr-dm-store';
import type { StoreKey } from './store-key';

// The space's Nostr chats while Erevos is closed or out of sight on Sailfish OS: the helper
// (sailfish/watch, nostrwait.h) listens at the Nostr servers the space reads on (lib/nostr-dm.ts
// readRelays), and says how many messages came, with the same notice as for Erevos's own chats,
// never from whom or what. No server of Erevos's own stands between, as for Matrix and XMPP: a Nostr
// server gives what is addressed to a key to whoever asks for it. So the helper is given the public
// key, which everyone the space writes to knows, and the servers' addresses; never the secret key, so
// it can open nothing, and it cannot answer a server that asks who reads (NIP-42), where nothing is
// heard until Erevos opens. The servers learn nothing new: the same key is asked for from the same
// address as while Erevos is open. On unless the owner turned it off on the Nostr chats' screen
// (NostrDmState.closedQuiet), and never for a hidden place's own key.

/** What the helper is given to listen for: the public key, and each server with the kinds of messages asked there. */
export type NostrWatch = { key: string; servers: { url: string; kinds: number[] }[] };

// The most servers the helper takes (sailfish/watch/src/watcher.cpp).
const MOST_SERVERS = 8;
// NIP-59's wrap: a private message as NIP-17 sends it.
const WRAP_KIND = 1059;

// Reached straight, as the helper goes: never an onion address, nor one without TLS.
const straight = (url: string): boolean => /^wss:\/\//i.test(url) && !/^wss:\/\/[^/:]+\.onion(?=[:/]|$)/i.test(url);

/**
 * What the helper listens for on Nostr for the account `state`, or null for nothing: with none, with
 * its notices while closed turned off, or when it goes only through Tor (lib/account-tor.ts), which
 * the helper has not. Its inbox servers are asked for both kinds of private message, the others only
 * for the old kind, as the account itself asks them (lib/nostr-dm-store.ts read).
 */
export function nostrWatchOf(state: NostrDmState | null, neverStraight: (choice: ReturnType<typeof accountTorOf>) => boolean = accountNeverStraight): NostrWatch | null {
  if (!state || state.closedQuiet === true || neverStraight(accountTorOf(state.tor))) return null;
  const inbox = new Set(state.inbox.map((url) => url.replace(/\/+$/, '')));
  const servers = readRelays(state)
    .filter(straight)
    .slice(0, MOST_SERVERS)
    .map((url) => ({ url, kinds: inbox.has(url) ? [WRAP_KIND, OLD_DM_KIND] : [OLD_DM_KIND] }));
  return servers.length > 0 ? { key: state.public, servers } : null;
}

/** What the helper listens for on Nostr for the space `space` opens with `key`; null for nothing. */
export async function nostrWatch(space: number, key: StoreKey): Promise<NostrWatch | null> {
  if (!canNostrChat() || !moduleOn('nostr')) return null;
  // As it is now, not yet kept (nostr-dm-store keeps it a little after each change); before it loaded, as kept.
  const now = nostrDmOf(space);
  return nostrWatchOf(now ? now.state : await loadNostrDm(space, key));
}

/** Has `listener` called each time what the helper listens for on Nostr changed for the space `space`: not at every message. Returns how to stop. */
export function onNostrWatch(space: number, listener: () => void): () => void {
  const said = () => {
    const now = nostrDmOf(space);
    return now ? JSON.stringify(nostrWatchOf(now.state)) : null;
  };
  let last = said();
  return onNostrDmChange(() => {
    const now = said();
    // Not loaded, or no longer: what was given stays.
    if (now === null || now === last) return;
    last = now;
    listener();
  });
}
