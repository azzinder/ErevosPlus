// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { Text } from './ui';
import { t } from '../lib/i18n';
import { moduleOn, type Module } from '../lib/modules';

/**
 * Erevos+: the networks whose own engines reach their servers by themselves (TDLib, Signal's,
 * Messenger's in Go, Facebook's page), not through the app's VPN (app/vpn.tsx):
 * said plainly while one of them is on, so the VPN page never promises more than it does.
 */
export const VPN_STRAIGHT: readonly Module[] = ['telegram', 'signal', 'messenger'];

export function VpnPlusNote() {
  if (!VPN_STRAIGHT.some((m) => moduleOn(m))) return null;
  return (
    <Text variant="caption" tone="muted">
      {t('Telegram, Signal and Messenger, Facebook with it, do not go through the VPN yet: they reach their own servers straight, even with Never without the VPN on, and those servers see your internet address.')}
    </Text>
  );
}
