// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

/**
 * A page of a service the owner fills in by themselves, in a window of its own, as the phone shows
 * one (WebSignInActivity.kt): 'messenger' is Messenger's sign-in on facebook.com, answered with its
 * cookies as JSON once it has c_user, xs and datr (for the engine's `login`); 'signalCaptcha' is
 * Signal's captcha, answered with what its signalcaptcha:// link carries (for `register`). Null when
 * the owner closed it.
 *
 * Each page has a session of its own in memory only (no "persist:" partition): nothing it was given
 * or kept stays on the computer once it closes. It goes only to https:, opens no other window and
 * no other app, and is asked for nothing (no camera, no microphone, no notifications).
 */

const crypto = require('node:crypto');

const PAGES = {
  messenger: 'https://www.facebook.com/',
  signalCaptcha: 'https://signalcaptchas.org/registration/generate.html',
};
const CAPTCHA = 'signalcaptcha://';
const NEEDED = ['c_user', 'xs', 'datr'];

/** The sign-in's cookies as the engine takes them (name → value), or null while it lacks one it needs. */
function cookieJar(cookies) {
  const jar = {};
  for (const c of cookies) if (c && typeof c.name === 'string' && typeof c.value === 'string') jar[c.name] = c.value;
  return NEEDED.every((name) => jar[name]) ? jar : null;
}

// Meta's pages with a question of the sign-in still open (the same in WebSignInActivity.kt): it
// gives the session's cookies before its last questions are answered, and taken then the sign-in
// could stay half made (#266).
const ASKS = ['/checkpoint', '/two_factor', '/two_step_verification', '/auth_platform', '/challenge', '/consent', '/privacy/consent'];

/** Whether Messenger's sign-in still asks the owner something at this address. */
function stillAsks(url) {
  try {
    const { pathname } = new URL(url);
    return ASKS.some((path) => pathname === path || pathname.startsWith(`${path}/`));
  } catch {
    return false;
  }
}

/** What a signalcaptcha:// link carries, or null for any other address. */
function captchaOf(url) {
  return typeof url === 'string' && url.startsWith(CAPTCHA) ? url.slice(CAPTCHA.length) : null;
}

const open = new Set();

/**
 * Shows the page and answers what it gave (see above). `electron` is { BrowserWindow, session };
 * `parent` the app's window; `agent` the browser name the engine goes by ('' for the window's own).
 */
function webSignIn(electron, kind, { parent, agent = '', icon } = {}) {
  const page = PAGES[kind];
  if (!page) return Promise.reject(new Error(`No such page: ${kind}`));
  const { BrowserWindow, session } = electron;
  const ses = session.fromPartition(`erevos-sign-in-${crypto.randomBytes(8).toString('hex')}`);
  // Its spell checker fetches no dictionary from Google either: main.js says it for the app's own session only.
  ses.setSpellCheckerLanguages([]);
  ses.setPermissionRequestHandler((_contents, _permission, callback) => callback(false));
  ses.setPermissionCheckHandler(() => false);
  if (agent) ses.setUserAgent(agent);
  // Nothing is downloaded from it.
  ses.on('will-download', (event) => event.preventDefault());
  const win = new BrowserWindow({
    parent: parent ?? undefined,
    width: 520,
    height: 760,
    autoHideMenuBar: true,
    ...(icon ? { icon } : {}),
    webPreferences: { session: ses, contextIsolation: true, sandbox: true, nodeIntegration: false, javascript: true },
  });
  open.add(win);
  return new Promise((resolve) => {
    let answered = false;
    let timer = null;
    const answer = (value) => {
      if (answered) return;
      answered = true;
      if (timer) clearInterval(timer);
      resolve(value);
      if (!win.isDestroyed()) win.close();
    };
    const look = async () => {
      if (answered || kind !== 'messenger' || win.isDestroyed() || stillAsks(win.webContents.getURL())) return;
      try {
        const jar = cookieJar(await ses.cookies.get({ url: 'https://www.facebook.com' }));
        if (jar) answer(JSON.stringify(jar));
      } catch {
        // Looked at again with the next page, or in a while.
      }
    };
    const going = (event, url) => {
      const captcha = kind === 'signalCaptcha' ? captchaOf(url) : null;
      if (captcha !== null) {
        event.preventDefault();
        answer(captcha);
      } else if (!/^https:/.test(url)) {
        event.preventDefault();
      }
    };
    win.webContents.on('will-navigate', going);
    win.webContents.on('will-redirect', going);
    win.webContents.on('will-frame-navigate', (event) => {
      const captcha = kind === 'signalCaptcha' ? captchaOf(event.url) : null;
      if (captcha !== null) {
        event.preventDefault();
        answer(captcha);
      } else if (!/^(https:|about:blank)/.test(event.url)) {
        event.preventDefault();
      }
    });
    // No other window and no other app: a captcha's answer that comes as a new window is taken.
    win.webContents.setWindowOpenHandler(({ url }) => {
      const captcha = kind === 'signalCaptcha' ? captchaOf(url) : null;
      if (captcha !== null) answer(captcha);
      return { action: 'deny' };
    });
    // Its title is the site it shows, never the page's own words: the owner sees where they type.
    const named = (url) => {
      try {
        if (!win.isDestroyed()) win.setTitle(new URL(url).host || url);
      } catch {
        // Not an address: the title stays.
      }
    };
    win.on('page-title-updated', (event) => event.preventDefault());
    named(page);
    win.webContents.on('did-finish-load', () => void look());
    win.webContents.on('did-navigate', (_event, url) => {
      named(url);
      void look();
    });
    win.webContents.on('did-navigate-in-page', () => void look());
    if (kind === 'messenger') timer = setInterval(() => void look(), 1000);
    win.on('closed', () => {
      open.delete(win);
      if (timer) clearInterval(timer);
      // Nothing the page was given or kept stays, even in memory.
      void ses.clearStorageData().catch(() => undefined);
      void ses.clearCache().catch(() => undefined);
      if (!answered) {
        answered = true;
        resolve(null);
      }
    });
    win.loadURL(page).catch(() => undefined);
  });
}

/** Closes every such page (the space locks or closes, or the panic button): each answers null. */
function closeSignIns() {
  for (const win of [...open]) if (!win.isDestroyed()) win.close();
}

module.exports = { webSignIn, closeSignIns, cookieJar, captchaOf, stillAsks };
