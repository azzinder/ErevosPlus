// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { inMatrixCall, onMatrixCallChange } from './matrix-calls';
import { onMessengerChange } from './messenger-store';
import { signalCallOn } from './signal-ring';
import { telegramCallOn } from './telegram-ring';
import { onTelegramChange } from './telegram-store';

// The calls of the other networks that ring and go on over Erevos's own screens: Telegram's,
// Signal's and Matrix's. A Session call has an Android screen of its own, which pauses what plays.

/** Whether one of them rings or goes on. */
export const networkCallOn = (): boolean => inMatrixCall() || telegramCallOn() || signalCallOn();

/** Tells `began` as one of them begins, once, and not of what comes while it goes on. Returns how to stop. */
export function onNetworkCall(began: () => void): () => void {
  let was = networkCallOn();
  const look = () => {
    const on = networkCallOn();
    const now = on && !was;
    was = on;
    if (now) began();
  };
  const off = [onMatrixCallChange(look), onTelegramChange(look), onMessengerChange(look)];
  return () => {
    for (const one of off) one();
  };
}
