// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { clearWords } from '../lib/clear-plus';
import { space } from '../theme/colors';
import { useTheme } from '../theme/context';
import { Text } from './ui';

/** Clear view's line above a message of a Telegram, Messenger, Signal or Session chat (lib/clear-plus.ts): at the left, as the message under it. */
export function ClearWhoLine({ who, when, where }: { who: string; when: string; where: string }) {
  const { colors } = useTheme();
  return (
    <Text variant="label" color={colors.textMuted} style={{ paddingHorizontal: space.xs, alignSelf: 'flex-start' }}>
      {clearWords(who, when, where)}
    </Text>
  );
}
