// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { checkedPersonColours, MAX_PERSON_COLOURS, pickedColour, withPersonColour, type PersonColours } from './person-colour';

// The colours chosen for people's bubbles (lib/person-colour.ts) in the groups of Telegram, Signal,
// Session and Messenger (Erevos+). Those chats are the engines' own, so the colours are kept beside
// what else each chat has of its own on this device (lock/telegram-data.ts, lock/msg-own-data.ts),
// encrypted with the space: neither the engines nor the services hear of them.

/** Each group's colours, by its chat: a Telegram chat id, or a home row (`signal:` and its key). */
export type ChatColours = Record<string, PersonColours>;

/** The most groups of one file with colours: past it, those changed longest ago are forgotten. */
export const MAX_COLOUR_CHATS = 300;

/** The colours as kept, checked: of chats named as `chat` says, and none where none is left. */
export function checkedChatColours(value: unknown, chat: RegExp): ChatColours {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};
  const kept: [string, PersonColours][] = [];
  for (const [id, colours] of Object.entries(value)) {
    const ok = chat.test(id) ? checkedPersonColours(colours) : undefined;
    if (ok) kept.push([id, ok]);
  }
  return Object.fromEntries(kept.slice(-MAX_COLOUR_CHATS));
}

/** The colours with `who`'s in `chat` set to `hex`, or Automatic again with ''. */
export function withChatColour(all: ChatColours, chat: string, who: string, hex: string): ChatColours {
  let before = all[chat] as PersonColours | undefined;
  // Telegram's people are numbers, which an object lists from the lowest up, whenever they were set:
  // with no room left, someone else's goes first, so it is never the one just chosen.
  if (before && hex && !pickedColour(before, who) && Object.keys(before).length >= MAX_PERSON_COLOURS) before = Object.fromEntries(Object.entries(before).slice(1));
  const own = withPersonColour(before, who, hex);
  // Last, as the one changed last.
  const rest = Object.entries(all).filter(([id]) => id !== chat);
  return Object.fromEntries((own ? [...rest, [chat, own] as const] : rest).slice(-MAX_COLOUR_CHATS));
}

/** Where a network has its colours in memory, once `ready`, and how it writes them. */
export type ColoursPlace = { ready?: () => Promise<void>; get: () => ChatColours; set: (all: ChatColours) => void; save: () => Promise<void> };

/**
 * Changes colours one after another, each from what the one before left, so two chosen at once are
 * both kept. Shown at once; one that could not be written is taken back, and its error thrown.
 */
export function colourChanges(): (place: ColoursPlace, chat: string, who: string, hex: string) => Promise<void> {
  let last: Promise<unknown> = Promise.resolve();
  return (place, chat, who, hex) => {
    const run = last.then(async () => {
      await place.ready?.();
      const was = pickedColour(place.get()[chat], who);
      place.set(withChatColour(place.get(), chat, who, hex));
      try {
        await place.save();
      } catch (error) {
        place.set(withChatColour(place.get(), chat, who, was));
        throw error;
      }
    });
    last = run.catch(() => undefined);
    return run;
  };
}
