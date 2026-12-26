// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { onHiddenPlaceChange, openHiddenPlace } from './hidden-contacts';
import { hiddenAnswerAt, takeHiddenAnswer } from './hidden-ring';
import { actingWhere, onActingWhere, type NetworkWhere } from './network-place';
import type { NetworkRinger } from './network-ring';
import type { TgCall } from './telegram-calls';
import { onTelegramChange, telegramAwayChats, telegramCallNow, telegramKeptChats, telegramRangClosed } from './telegram-store';

// Which Telegram call shows, and rings, on this phone (components/telegram-call.tsx): the space's,
// or the open hidden place's. A call to a hidden place that is closed does not show: it rings with
// no name (lib/telegram-store.ts), and shows here once its hidden chats open, answered at once when
// they were opened to answer it (components/hidden-ring-screen.tsx).

export type ShownTelegramCall = { call: TgCall; where: NetworkWhere };

/** The call to show: that of the account whose screen is on top, else the open hidden place's, else the space's.
 *  None of the place's once its hidden chats close, though its account is told of it a moment later. */
export function shownTelegramCall(): ShownTelegramCall | null {
  const acting = actingWhere();
  for (const where of [acting, acting === 'place' ? 'space' : 'place'] as const) {
    const call = where === 'place' && !openHiddenPlace() ? null : telegramCallNow(where);
    if (call) return { call, where };
  }
  return null;
}

/** Whether a Telegram call rings or goes on: the one that shows, or that of `where` alone. */
export function telegramCallOn(where?: NetworkWhere): boolean {
  const call = where ? telegramCallNow(where) : shownTelegramCall()?.call;
  return !!call && call.stage !== 'ended';
}

/**
 * Whether the call shows no name: that of a hidden place answered with its hidden chats left closed
 * (app/chat.tsx `callOnly`), or of someone whose chat is kept in hidden chats that are not open.
 */
export function telegramCallNameless({ call, where }: ShownTelegramCall): boolean {
  if (where === 'place') return !!openHiddenPlace()?.nameless;
  return telegramAwayChats().has(call.userId) && (!!openHiddenPlace()?.nameless || !telegramKeptChats().includes(call.userId));
}

// A call by its account and its own number there, which another account's can have too.
const idOf = ({ call, where }: ShownTelegramCall): string => `${where === 'place' ? `place ${openHiddenPlace()?.pocket ?? ''}` : where} ${call.id}`;

// The call being answered as its hidden chats were opened for it: it rings no more meanwhile.
let taken = '';

// Whether it rang while its hidden place was closed, and the place was opened to answer it.
function opensToAnswer(shown: ShownTelegramCall): boolean {
  const place = shown.where === 'place' ? openHiddenPlace() : null;
  return !!place && shown.call.stage === 'ringing' && telegramRangClosed(shown.call.id) && hiddenAnswerAt(place.space, place.pocket) !== null;
}

/** Whether the call that shows is to be answered at once, as its hidden chats were opened to answer it. Asking takes it. */
export function takeTelegramAnswer(shown: ShownTelegramCall): boolean {
  if (!opensToAnswer(shown) || !takeHiddenAnswer()) return false;
  taken = idOf(shown);
  return true;
}

/** Rings with `ringer` (lib/network-ring-phone.ts) for the call that shows, with its chat's own ringtone where it has one, for as long as the space is open. Returns how to stop. */
export function watchTelegramRing(ringer: NetworkRinger): () => void {
  const follow = () => {
    const shown = shownTelegramCall();
    if (!shown) return ringer.follow(null, { chat: '' });
    const { call, where } = shown;
    const id = idOf(shown);
    const answering = call.stage === 'ringing' && (taken === id || opensToAnswer(shown));
    const pocket = where === 'place' ? openHiddenPlace()?.pocket : undefined;
    // A private chat has the number of the one it is with.
    ringer.follow({ id, video: call.video, stage: answering ? 'answering' : call.stage }, { chat: `telegram:${call.userId}`, ...(pocket === undefined ? {} : { pocket }) });
  };
  const stops = [onTelegramChange(follow), onActingWhere(follow), onHiddenPlaceChange(follow)];
  follow();
  return () => {
    stops.forEach((stop) => stop());
    taken = '';
    ringer.follow(null, { chat: '' });
  };
}
