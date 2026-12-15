// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { Text } from './ui';
import { t } from '../lib/i18n';
import { moduleOn, type Module } from '../lib/modules';
import { SHELL } from '../lib/shell';

/**
 * Erevos+: the networks whose own engines reach their servers by themselves (TDLib, Signal's,
 * Session's, Messenger's in Go, Facebook's page) go through the VPN's door too (lib/account-door.ts),
 * as Erevos's own do; an account set to go through Tor goes by Tor, which itself goes through the
 * VPN on a phone: said on the VPN page (app/vpn.tsx) while
 * one of them is on, with their calls, which stay off as Erevos's own do. On a computer the proxy
 * carries them only if it is SOCKS5 (Messenger's only on the computer itself), and Session waits.
 */
export const VPN_NETWORKS: readonly Module[] = ['telegram', 'signal', 'session', 'messenger'];

export function VpnPlusNote() {
  if (!VPN_NETWORKS.some((m) => moduleOn(m))) return null;
  return (
    <Text variant="caption" tone="muted">
      {SHELL === 'electron'
        ? t('On this computer, Telegram, Signal and Messenger go through the proxy only if it is SOCKS5, Messenger only if it is on this computer, and Session waits while it is on: otherwise they wait and say why. Their calls stay off.')
        : t('Telegram, Signal, Session and Messenger, Facebook with it, go through the VPN too; an account of theirs set to go through Tor goes by Tor, and Tor itself goes through the VPN. Calls on Signal go through it as well, by the call servers of Signal alone; those on Telegram and Session do not, and ask first, each time, whether to call or answer without the VPN.')}
    </Text>
  );
}

/** Erevos+'s networks besides its own chats: the VPN carries them too, and none is post-quantum as they are. */
export const QUANTUM_NETWORKS: readonly Module[] = ['telegram', 'signal', 'session', 'messenger', 'matrix', 'xmpp', 'nostr'];

/**
 * Erevos+: said under the VPN page's line on post-quantum (app/vpn.tsx, #228), while one of the other
 * networks is on, as «in chats» there would read as all of them. Only Erevos's own chats and small groups
 * are; on Signal its chats with one person (PQXDH and SPQR, libsignal v0.108.2), not its groups or calls.
 */
export function VpnPlusQuantum() {
  if (!QUANTUM_NETWORKS.some((m) => moduleOn(m))) return null;
  return (
    <Text variant="caption" tone="muted">
      {t('Only Erevos\'s own chats and small groups are post-quantum. Telegram, Session, Messenger, Matrix, XMPP and Nostr encrypt in their own way, which is not post-quantum; on Signal, only chats with one person are.')}
    </Text>
  );
}
