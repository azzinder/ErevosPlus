// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

import { createElement, useEffect, useRef, type ComponentType } from 'react';
import type { ViewProps } from 'react-native';
import type { EventSubscription } from 'expo-modules-core';
import { webmToOgg } from '../../lib/ogg-opus';
import { randomBytes } from '../../lib/crypto';
import { SHELL, shellFetch } from '../../lib/shell';
import type { TelegramCallsNative, TelegramNative, TelegramVoice } from './index';

export type { TelegramCallsNative, TelegramNative, TelegramVoice } from './index';

// Telegram in Erevos+ on a computer: TDLib runs in the desktop shell (desktop/telegram.js), and this
// is the phone's native module (index.ts) over the shell's /__telegram. Only in the Erevos+ build for
// computers (EXPO_PUBLIC_TELEGRAM=1, .github/workflows/erevosgram.yml); in a browser, in the plain
// Erevos and on Sailfish OS `telegramNative` is null and nothing of Telegram shows (lib/modules.ts).
// Telegram's calls stay on the phone for now: their sound is NTgCalls, which only the phone has.

const HERE = SHELL === 'electron' && process.env.EXPO_PUBLIC_TELEGRAM === '1';

const b64 = (bytes: Uint8Array) => {
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s);
};

async function ask(op: string, params: Record<string, string> = {}, init: RequestInit = {}): Promise<Response> {
  const query = new URLSearchParams({ op, ...params });
  return shellFetch(`/__telegram?${query}`, init);
}

type Listener = (event: { slot: string; updates: string[] }) => void;
const listeners = new Set<Listener>();
let polling = false;

// The shell keeps TDLib's updates until they are asked for; one request waits a while for some.
async function poll(): Promise<void> {
  if (polling) return;
  polling = true;
  await telegramReady().catch(() => undefined);
  let after = 0;
  let failures = 0;
  while (listeners.size > 0) {
    try {
      const answer = (await (await ask('updates', { after: String(after) })).json()) as { after: number; batches: { slot: string; updates: string[] }[] };
      after = answer.after;
      failures = 0;
      for (const batch of answer.batches) for (const listener of listeners) listener(batch);
    } catch {
      // The shell is busy or restarting: again in a while, longer each time.
      failures++;
      await new Promise((resolve) => setTimeout(resolve, Math.min(30_000, 500 * 2 ** failures)));
    }
  }
  polling = false;
}

// A voice message, recorded by the browser in WebM with Opus and put in Ogg (lib/ogg-opus.ts) as
// Telegram plays it; how loud it is ten times a second for its waveform, as the phone's Voice.kt.
type Recording = { recorder: MediaRecorder; stream: MediaStream; context: AudioContext; timer: ReturnType<typeof setInterval>; chunks: Blob[]; levels: number[]; started: number };
let recording: Recording | null = null;

function stopRecording(r: Recording) {
  clearInterval(r.timer);
  for (const track of r.stream.getTracks()) track.stop();
  void r.context.close().catch(() => undefined);
}

/** Up to 100 bars of 0–31, packed five bits each, low bits first, as Telegram's apps write them (Voice.kt waveform). */
export function telegramWaveform(levels: readonly number[]): Uint8Array {
  if (levels.length === 0) return new Uint8Array(0);
  const count = Math.min(100, levels.length);
  const bars = Array.from({ length: count }, (_, i) => {
    const from = Math.floor((i * levels.length) / count);
    const to = Math.max(from + 1, Math.floor(((i + 1) * levels.length) / count));
    return Math.max(...levels.slice(from, to));
  });
  const peak = Math.max(1, ...bars);
  const out = new Uint8Array(Math.floor((count * 5 + 7) / 8));
  bars.forEach((level, i) => {
    const v = Math.floor((level * 31) / peak) & 31;
    const bit = i * 5;
    const at = Math.floor(bit / 8);
    const shifted = v << bit % 8;
    out[at] |= shifted & 0xff;
    if (shifted > 0xff && at + 1 < out.length) out[at + 1] |= shifted >> 8;
  });
  return out;
}

// The slot acting now (lib/telegram-store.ts telegramSlotNow, given by lib/telegram-out.web.ts):
// what is written to send is named by it, so the shell deletes it as that space closes.
let outSlot: () => string = () => '';

/** Where the slot acting now is asked, for what is written to send. */
export function setTelegramOutSlot(slotNow: () => string): void {
  outSlot = slotNow;
}

/** A file for TDLib to send, written by the shell where TDLib reads it, named by its slot: its path. */
export async function telegramOutFile(name: string, bytes: Uint8Array | Blob, slot = outSlot()): Promise<string> {
  const answer = (await (await ask('out', { name, slot }, { method: 'PUT', body: bytes as BodyInit })).json()) as { path: string };
  return answer.path;
}

// No call methods: without them the app offers no Telegram call here (lib/telegram-store.ts callSound).
const web: Omit<TelegramNative, keyof TelegramCallsNative> & Pick<TelegramNative, 'addListener'> = {
  available: () => HERE,
  slots: () => slotsNow,
  async open(slot, key, lang, proxy = '') {
    await telegramReady();
    await ask('open', { slot, lang }, { method: 'PUT', body: JSON.stringify({ key: b64(key), proxy }) });
  },
  async send(slot, request) {
    return (await ask('send', { slot }, { method: 'POST', body: request })).text();
  },
  async close(slot) {
    await ask('close', { slot }, { method: 'PUT' });
  },
  async wipe(slot) {
    await ask('wipe', { slot }, { method: 'PUT' });
    slotsNow = slotsNow.filter((s) => s !== slot);
  },
  async signIn(slot) {
    const answer = await ask('signIn', { slot });
    return answer.status === 204 ? null : answer.text();
  },
  async putSignIn(slot, signIn) {
    const answer = (await (await ask('putSignIn', { slot }, { method: 'PUT', body: signIn })).json()) as { put: boolean };
    return answer.put;
  },
  addListener(event: string, listener: unknown): EventSubscription {
    // Only TDLib's updates: there is no call sound here to say anything.
    if (event !== 'onUpdates') return { remove: () => undefined };
    listeners.add(listener as Listener);
    void poll();
    return { remove: () => listeners.delete(listener as Listener) };
  },
  async voiceStart() {
    if (recording) return true;
    let stream: MediaStream;
    try {
      stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
    } catch {
      return false;
    }
    const type = 'audio/webm;codecs=opus';
    if (!MediaRecorder.isTypeSupported(type)) {
      for (const track of stream.getTracks()) track.stop();
      return false;
    }
    const recorder = new MediaRecorder(stream, { mimeType: type, audioBitsPerSecond: 32_000 });
    const context = new AudioContext();
    const analyser = context.createAnalyser();
    analyser.fftSize = 2048;
    context.createMediaStreamSource(stream).connect(analyser);
    const samples = new Float32Array(analyser.fftSize);
    const r: Recording = {
      recorder,
      stream,
      context,
      chunks: [],
      levels: [],
      started: Date.now(),
      timer: setInterval(() => {
        analyser.getFloatTimeDomainData(samples);
        let peak = 0;
        for (const s of samples) peak = Math.max(peak, Math.abs(s));
        r.levels.push(Math.round(peak * 32767));
      }, 100),
    };
    recorder.ondataavailable = (e) => {
      if (e.data.size > 0) r.chunks.push(e.data);
    };
    recorder.start();
    recording = r;
    return true;
  },
  async voiceStop(): Promise<TelegramVoice | null> {
    const r = recording;
    if (!r) return null;
    recording = null;
    const ms = Date.now() - r.started;
    const done = new Promise<void>((resolve) => (r.recorder.onstop = () => resolve()));
    r.recorder.stop();
    await done;
    stopRecording(r);
    if (ms < 1000) return null;
    const webm = new Uint8Array(await new Blob(r.chunks).arrayBuffer());
    const [a, b, c, d] = randomBytes(4);
    const ogg = webmToOgg(webm, (a | (b << 8) | (c << 16) | (d << 24)) >>> 0);
    if (!ogg) return null;
    const path = await telegramOutFile('voice.ogg', ogg);
    return { path, seconds: Math.round(ms / 1000), waveform: b64(telegramWaveform(r.levels)), opus: true };
  },
  async voiceCancel() {
    const r = recording;
    if (!r) return;
    recording = null;
    r.recorder.onstop = null;
    try {
      r.recorder.stop();
    } catch {
      // Stopped already.
    }
    stopRecording(r);
  },
  async stickerWebp(png) {
    const picture = await createImageBitmap(new Blob([png as BlobPart], { type: 'image/png' }));
    const scale = 512 / Math.max(picture.width, picture.height);
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(picture.width * scale));
    canvas.height = Math.max(1, Math.round(picture.height * scale));
    canvas.getContext('2d')?.drawImage(picture, 0, 0, canvas.width, canvas.height);
    picture.close();
    const webp = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/webp', 1));
    if (!webp || webp.type !== 'image/webp') throw new Error('not a picture');
    return telegramOutFile('sticker.webp', webp);
  },
};

// The slots with a folder on the computer, asked once as the page starts (`slots` answers at once,
// as the phone's does), and kept as they open and are wiped.
let slotsNow: string[] = [];
let fileBase = '';

/** Asks the shell for the slots, and for where TDLib's files are shown from: as the first space opens its Telegram, or the updates are first asked for. */
export async function telegramReady(): Promise<void> {
  if (!HERE || fileBase) return;
  const info = (await (await ask('info')).json()) as { slots: string[]; files: string };
  slotsNow = info.slots;
  fileBase = info.files;
}

/** A file TDLib downloaded, as the page shows it: the shell's address for it (main.js /__tgfile). */
export function telegramFileUri(path: string): string {
  return `${fileBase}?p=${encodeURIComponent(path)}`;
}

// Typed as the phone's module, which has the calls too: lib/telegram-store.ts asks for each before using it.
export const telegramNative: TelegramNative | null = HERE ? (web as unknown as TelegramNative) : null;

/** No calls on a computer yet: no video either. */
export const TelegramVideoView: ComponentType<ViewProps & { side: 'local' | 'remote' }> | null = null;

type ShownProps = ViewProps & { path: string; controls?: boolean };

// A path or the shell's address for it, as an <img>, <video> or the sticker's player takes it.
const shown = (path: string) => (path.startsWith('app:') || path.startsWith('blob:') ? path : telegramFileUri(path.replace(/^file:\/\//, '')));

function styleOf(style: ViewProps['style']): Record<string, unknown> {
  const flat = Array.isArray(style) ? Object.assign({}, ...style.flat(Infinity as 1).filter(Boolean)) : (style ?? {});
  return flat as Record<string, unknown>;
}

/** A sticker that moves: a WebM one played round and round, an animated one (.tgs, Lottie) drawn by lottie-web. */
function StickerWeb({ path, style }: ShownProps) {
  const box = useRef<HTMLDivElement | null>(null);
  const src = shown(path);
  const lottie = /\.tgs($|\?|%)/i.test(path);
  useEffect(() => {
    if (!lottie || !box.current) return;
    let stopped = false;
    let player: { destroy(): void } | null = null;
    void (async () => {
      const [{ gunzipSync }, lottieWeb] = await Promise.all([import('fflate'), import('lottie-web/build/player/lottie_light')]);
      const packed = new Uint8Array(await (await fetch(src)).arrayBuffer());
      const animation = JSON.parse(new TextDecoder().decode(gunzipSync(packed))) as object;
      if (stopped || !box.current) return;
      player = lottieWeb.default.loadAnimation({ container: box.current, renderer: 'svg', loop: true, autoplay: true, animationData: animation });
    })().catch(() => undefined);
    return () => {
      stopped = true;
      player?.destroy();
    };
  }, [src, lottie]);
  if (lottie) return createElement('div', { ref: box, style: styleOf(style) });
  return createElement('video', { src, autoPlay: true, loop: true, muted: true, playsInline: true, style: { objectFit: 'contain', ...styleOf(style) } });
}

/** A message's video or GIF: muted and round and round, or with sound and the browser's own controls. */
function MediaWeb({ path, controls, style }: ShownProps) {
  return createElement('video', {
    src: shown(path),
    autoPlay: !controls,
    loop: !controls,
    muted: !controls,
    controls: !!controls,
    playsInline: true,
    style: { objectFit: 'contain', backgroundColor: '#000', ...styleOf(style) },
  });
}

export const TelegramStickerView: ComponentType<ViewProps & { path: string }> | null = HERE ? StickerWeb : null;
export const TelegramMediaView: ComponentType<ViewProps & { path: string; controls?: boolean }> | null = HERE ? MediaWeb : null;
