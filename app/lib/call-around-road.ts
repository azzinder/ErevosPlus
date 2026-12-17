// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+: the question before a call of Telegram, Signal or Session goes around the app's VPN
// (lib/call-around-vpn.ts), and the DNS road that opened by itself (lib/road-auto.ts). While that
// road runs where the person set no VPN, these networks go straight as they went before it
// (lib/account-door.ts vpnDoor, roadInsteadOfNone), so a call of theirs goes straight as it would
// have then: nothing to ask. With a VPN of theirs set, asked each time as with any VPN on. Apart
// from lib/account-door.ts, as the question brings in the alert (React Native) and the engines'
// stores stay plain.

import { askAroundVpn } from './call-around-vpn';
import { roadInsteadOfNone } from './account-door';

/** askAroundVpn for a call of Telegram, Signal or Session: true at once while the road that opened by itself runs where no VPN of theirs is set. */
export function askAroundVpnHere(answer = false): Promise<boolean> {
  return roadInsteadOfNone() ? Promise.resolve(true) : askAroundVpn(answer);
}
