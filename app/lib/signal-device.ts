// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Signal's «New device» (Wire #187, for Erevos+): Signal keeps a chat going when someone's safety
// number changes (a new phone, a new install, or someone in between). Its engine says it once, as
// a line in the chat (messenger/signal engine.rs check_identity, id `sg:info:…`); here that line is
// read, kept until the owner has taken it in (lock/msg-own-data.ts `signalNew`), and said in the
// app's language over the messages (components/msg-chat.tsx). Nothing is imported here: the kept
// file (lock/) reads it too.

/** Whose key changed in a chat and when this phone learned it. */
export type KeyChange = { at: number; name: string };

/** The chats kept with a change not taken in yet, at most. */
export const MAX_KEY_CHANGES = 200;

/** Whether a message is the engine's own line about a changed safety number, not something written. */
export function isKeyNote(id: string): boolean {
  return id.startsWith('sg:info:');
}

/** The change an engine's event tells of: its chat, when, and whose. Null for every other event. */
export function keyChangeOf(event: unknown): ({ key: string } & KeyChange) | null {
  const e = (event ?? {}) as Record<string, unknown>;
  if (e.type !== 'message') return null;
  const raw = (e.message ?? {}) as Record<string, unknown>;
  const key = String(raw.thread ?? '');
  if (!key || /\s/.test(key) || key.length > 200 || !isKeyNote(String(raw.id ?? ''))) return null;
  const at = typeof raw.ms === 'number' && Number.isFinite(raw.ms) && raw.ms > 0 ? raw.ms : Date.now();
  return { key, at, name: typeof raw.name === 'string' ? raw.name.slice(0, 80) : '' };
}

/** What is kept of them, read back: only chats by their keys, each with a time and a name. */
export function checkedKeyChanges(value: unknown): Record<string, KeyChange> {
  const kept: Record<string, KeyChange> = {};
  const all = value && typeof value === 'object' && !Array.isArray(value) ? Object.entries(value as Record<string, unknown>) : [];
  for (const [key, change] of all.slice(-MAX_KEY_CHANGES)) {
    const c = (change ?? {}) as { at?: unknown; name?: unknown };
    if (!/^[^\s]{1,200}$/.test(key) || typeof c.at !== 'number' || !Number.isFinite(c.at) || c.at <= 0) continue;
    kept[key] = { at: c.at, name: typeof c.name === 'string' ? c.name.slice(0, 80) : '' };
  }
  return kept;
}

/** With one more change: the newest of a chat stays, and the oldest chats go past the most kept. */
export function withKeyChange(all: Record<string, KeyChange>, key: string, change: KeyChange): Record<string, KeyChange> {
  const next = { ...all };
  delete next[key];
  next[key] = change;
  return Object.fromEntries(Object.entries(next).slice(-MAX_KEY_CHANGES));
}
