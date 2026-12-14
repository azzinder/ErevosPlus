// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Erevos+: the latest messages a Telegram, Signal, Session or Messenger chat draws at first, and how
// many more each time it is scrolled up to its start (app/telegram-chat.tsx, components/msg-chat.tsx).
// The chat with an Erevos contact has one list that draws only what is near the screen
// (components/message-list.tsx) and no pages of its own; these chats come to that list later, one
// by one, and keep their pages until then.
export const THREAD_PAGE = 100;
