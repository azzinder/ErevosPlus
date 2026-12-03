// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import type { ComponentType } from 'react';
import type { ViewProps } from 'react-native';
import type { EventSubscription } from 'expo-modules-core';
import { SHELL, shellFetch } from '../../lib/shell';
import type { MessengerNative, MessengerService } from './index';

export type { MessengerNative, MessengerService } from './index';

// Signal, Messenger and Session in Erevos+ on a computer: their engines (messenger/ at the top of
// the repository, built as C libraries; Session's, the phone's in JavaScript over Session's own
// library) run in the desktop shell (desktop/engines.js), and this is the
// phone's native module (index.ts) over the shell's /__engines. Only in the Erevos+ build for
// computers (EXPO_PUBLIC_ENGINES, .github/workflows/erevosgram.yml), and only the services it
// names; in a browser, in the plain Erevos and on Sailfish OS `messengerNative` is null and nothing
// of them shows (lib/modules.ts). Their calls, Messenger's case and Facebook stay on the phone for
// now (SESSION_CALLS); a sign-in page or Signal's captcha shows in a window of the shell's own (desktop/sign-in.js).

/** The services this build has on a computer: 'signal', 'messenger', 'session'. */
export const DESKTOP_ENGINES: readonly MessengerService[] =
  SHELL === 'electron'
    ? String(process.env.EXPO_PUBLIC_ENGINES ?? '')
        .split(',')
        .map((s: string) => s.trim())
        .filter((s: string): s is MessengerService => s === 'signal' || s === 'messenger' || s === 'session')
    : [];

const HERE = DESKTOP_ENGINES.length > 0;

/** No Session calls on a computer: no call buttons (components/session-more.tsx). */
export const SESSION_CALLS = false;

async function ask(op: string, params: Record<string, string> = {}, init: RequestInit = {}): Promise<Response> {
  const query = new URLSearchParams({ op, ...params });
  return shellFetch(`/__engines?${query}`, init);
}

async function okOf(answer: Response): Promise<Response> {
  if (!answer.ok) throw new Error((await answer.text().catch(() => '')) || `The engines answered ${answer.status}`);
  return answer;
}

type Listener = (event: { service: MessengerService; json: string }) => void;
const listeners = new Set<Listener>();
let polling = false;

// The shell keeps the engines' events until they are asked for; one request waits a while for some.
async function poll(): Promise<void> {
  if (polling) return;
  polling = true;
  let after = 0;
  let failures = 0;
  while (listeners.size > 0) {
    try {
      const answer = (await (await okOf(await ask('events', { after: String(after) }))).json()) as { after: number; events: { service: MessengerService; json: string }[] };
      after = answer.after;
      failures = 0;
      for (const event of answer.events) for (const listener of listeners) listener(event);
    } catch {
      // The shell is busy or restarting: again in a while, longer each time.
      failures++;
      await new Promise((resolve) => setTimeout(resolve, Math.min(30_000, 500 * 2 ** failures)));
    }
  }
  polling = false;
}

// Where the shell shows the engines' files from (main.js /__msgfile), and where what they fetch is
// written, asked once as they open.
let fileBase = '';
let cacheDir = '';

async function ready(): Promise<void> {
  if (!HERE || fileBase) return;
  const info = (await (await okOf(await ask('info'))).json()) as { files: string; cache: string };
  fileBase = info.files;
  cacheDir = info.cache;
}

/** A file of an engine's (file://…), as the page shows it: the shell's address for it; any other address as it is. */
export function msgFileUri(url: string): string {
  if (!url.startsWith('file://') || !fileBase) return url;
  return `${fileBase}?p=${encodeURIComponent(decodeURI(url.slice('file://'.length)))}`;
}

/** A file for an engine to send, written by the shell where the engine reads it: its path. */
export async function msgOutFile(name: string, bytes: Uint8Array): Promise<string> {
  const answer = (await (await okOf(await ask('out', { name }, { method: 'PUT', body: bytes as BodyInit }))).json()) as { path: string };
  return answer.path;
}

/** Deletes a file written to send, once it went. */
export async function msgDropOut(path: string): Promise<void> {
  await ask('drop', { p: path }, { method: 'DELETE' }).catch(() => undefined);
}

/** Where a picture or file an engine fetches (Messenger's `fetch`) is written: the shell's cache, which the page may show. */
export function msgCachePath(name: string): string {
  if (!cacheDir || !/^[\w.-]{1,120}$/.test(name)) throw new Error('No cache for the engines');
  return `${cacheDir}${cacheDir.includes('\\') ? '\\' : '/'}${name}`;
}

const notHere = () => Promise.reject(new Error('Not on a computer'));

const web: MessengerNative = {
  available: () => HERE,
  setInFront() {},
  async open() {
    await okOf(await ask('open', {}, { method: 'PUT' }));
    await ready();
  },
  async call(service, op, args) {
    const answer = await okOf(await ask('call', { service, op_: op }, { method: 'POST', body: args }));
    return answer.text();
  },
  async webSignIn(kind) {
    const answer = await okOf(await ask('signIn', { kind }));
    return answer.status === 204 ? null : answer.text();
  },
  closeWebPages() {
    void ask('closePages', {}, { method: 'PUT' }).catch(() => undefined);
  },
  setCallTexts() {},
  setSessionMuted() {},
  sessionCall: () => false,
  signalCall: notHere,
  signalAnswer: notHere,
  signalHangUp: notHere,
  signalMute: notHere,
  signalCamera: notHere,
  signalFlip: notHere,
  async close() {
    // As the phone's: Messenger's engine stops (the app is locked, or the module turned off), and
    // Session reads nothing until it starts again.
    if (DESKTOP_ENGINES.includes('messenger')) await this.call('messenger', 'stop', '{}').catch(() => undefined);
    if (DESKTOP_ENGINES.includes('session')) await this.call('session', 'stop', '{}').catch(() => undefined);
  },
  addListener(_event, listener): EventSubscription {
    listeners.add(listener);
    void poll();
    return { remove: () => void listeners.delete(listener) } as EventSubscription;
  },
};

/** The engines, in the Erevos+ build for computers. */
export const messengerNative: MessengerNative | null = HERE ? web : null;

/** No Signal calls on a computer yet: no video either, and no call buttons (components/msg-chat.tsx). */
export const SignalVideoView: ComponentType<ViewProps & { side: 'local' | 'remote' }> | null = null;
