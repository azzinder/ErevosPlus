// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { useLocalSearchParams, useRouter } from 'expo-router';
import { useEffect, useState, type ReactNode } from 'react';
import { AppState, View } from 'react-native';

import { ChatPinGate } from './chat-pin-gate';
import { useNetworkWhere } from '../lib/network-place';
import { telegramChatPin, telegramNow } from '../lib/telegram-store';
import { opensChat, RELOCK_MS } from '../lock/chat-pin';

// A Telegram chat locked with a PIN of its own asks for it on its own screen (app/telegram-chat.tsx).
// The screens that open over it, a message's thread and the chat's details, showed without it when
// opened by themselves, as a link can (12-21 AI-assisted security review): they ask too, unless
// the chat under them is open with its PIN right now.

const open = new Set<number>();

/** The chat's own screen says that it is open with its PIN, and when it no longer is. */
export function telegramPinOpen(chatId: number, on: boolean): void {
  if (on) open.add(chatId);
  else open.delete(chatId);
}

/**
 * For a screen of a Telegram chat other than the chat itself (its route's `id`, `hidden`, `kept`):
 * the PIN's screen while the chat is locked with one and not open, else null. A chat with no PIN
 * as the screen opens is never asked for one there, so locking it from its details keeps them open.
 */
export function useTelegramPinGate(): ReactNode | null {
  const router = useRouter();
  const { id, hidden, kept: keptParam } = useLocalSearchParams<{ id?: string; hidden?: string; kept?: string }>();
  const where = useNetworkWhere(hidden === '1', keptParam === '1');
  const chatId = Number(id);
  const kept = telegramChatPin(chatId, where);
  const [unlocked, setUnlocked] = useState(() => !kept || open.has(chatId));
  useEffect(() => {
    let away = 0;
    const subscription = AppState.addEventListener('change', (next) => {
      if (next === 'background') away = Date.now();
      else if (next === 'active' && away) {
        // As the chat's own screen: asked again once Erevos was away long enough.
        if (Date.now() - away > RELOCK_MS && telegramChatPin(chatId, where)) setUnlocked(false);
        away = 0;
      }
    });
    return () => subscription.remove();
  }, [chatId, where]);
  if (!kept || unlocked) return null;
  return (
    <View style={{ flex: 1 }}>
      <ChatPinGate
        name={telegramNow(where).state?.chats[chatId]?.title ?? ''}
        active
        open={async (pin) => {
          if (!(await opensChat(pin, kept))) return false;
          setUnlocked(true);
          return true;
        }}
        onBack={() => router.back()}
      />
    </View>
  );
}
