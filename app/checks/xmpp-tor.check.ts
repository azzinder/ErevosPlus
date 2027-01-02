// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// An XMPP account's Tor (lib/account-tor.ts, lib/xmpp-net.ts): Off unless chosen; the first
// switch's `true` read as Always; a chat «Through Tor» makes the whole account Always; and an
// account that must not go straight is never connected straight or over a WebSocket.

import assert from "node:assert/strict";
import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { after, test } from "node:test";

import type { AccountTor } from "../lib/account-tor";
import { setCore, type Core } from "../lib/core";
import { randomBytes } from "../lib/crypto";
import { XmppConnection, xmppTorWay, type XmppChat } from "../lib/xmpp";
import { connectXmpp, xmppThroughTor, type XmppServer } from "../lib/xmpp-net";
import { runXmpp, setXmppConnect, stopXmpp, xmppNow, xmppSend, xmppSetPlain, xmppSetTor, xmppSignIn } from "../lib/xmpp-store";
import { setCurrentSpace } from "../lock/keys";
import { DOMAIN, PASSWORD, person, Server } from "./xmpp-server";

const STOP = new Error("stop here");

function asked() {
  const ways: (AccountTor | undefined)[] = [];
  const connect = async (
    _domain: string,
    _given?: XmppServer,
    way?: AccountTor,
  ) => {
    ways.push(way);
    throw STOP;
  };
  return { ways, connect: connect as typeof connectXmpp };
}

const chat = (jid: string, tor?: true): XmppChat => ({
  jid,
  messages: [],
  unread: 0,
  lastAt: 0,
  ...(tor ? { tor } : {}),
});

test("the way that counts: Off unless chosen, the old switch is Always, and a chat through Tor makes the account Always", () => {
  assert.equal(xmppTorWay({ chats: {} }), "never");
  assert.equal(xmppTorWay({ tor: true, chats: {} }), "always");
  assert.equal(xmppTorWay({ tor: "space", chats: {} }), "space");
  assert.equal(
    xmppTorWay({ tor: "nonsense" as AccountTor, chats: {} }),
    "never",
  );
  assert.equal(
    xmppTorWay({
      tor: "never",
      chats: { a: chat("a@x.org"), b: chat("b@x.org", true) },
    }),
    "always",
  );
  assert.equal(
    xmppTorWay({ tor: "space", chats: { a: chat("a@x.org") } }),
    "space",
  );
});

test("the connection is asked for the way that counts", async () => {
  const base = {
    jid: "ann@example.org",
    password: "secret",
    resource: "Erevos.abc",
  };
  const { ways, connect } = asked();
  await assert.rejects(XmppConnection.open(base, connect), STOP);
  await assert.rejects(
    XmppConnection.open({ ...base, tor: true }, connect),
    STOP,
  );
  await assert.rejects(
    XmppConnection.open({ ...base, tor: "space" }, connect),
    STOP,
  );
  await assert.rejects(
    XmppConnection.open(
      {
        ...base,
        tor: "never",
        chats: { "ben@example.org": chat("ben@example.org", true) },
      },
      connect,
    ),
    STOP,
  );
  assert.deepEqual(ways, ["never", "always", "space", "always"]);
});

test("only through Tor: a WebSocket, or a build that makes no connections of its own, is refused, never gone to straight", async () => {
  // Here (the checks, like the web app) Erevos makes no TCP connections of its own.
  await assert.rejects(
    connectXmpp(
      "example.org",
      { websocket: "wss://example.org/xmpp" },
      "always",
    ),
    /only through Tor/,
  );
  await assert.rejects(
    connectXmpp("example.org", undefined, "always"),
    /only through Tor/,
  );
  assert.equal(xmppThroughTor("always"), false);
});

const built = new URL("./.core/erevos_ffi.js", import.meta.url);
const coreReady = existsSync(built);
after(() => setCore(null));

async function until(done: () => boolean, what: string, most = 8000): Promise<void> {
  for (const end = Date.now() + most; !done(); ) {
    if (Date.now() > end) assert.fail(`waited in vain for ${what}`);
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

test("another Tor way in the middle of a message: a new session, never the one before gone on with over the other way, and the message goes once", { skip: !coreReady }, async () => {
  const wasm = createRequire(import.meta.url)(built.pathname) as Record<string, (...args: never[]) => unknown>;
  setCore(Object.fromEntries(Object.entries(wasm).map(([name, fn]) => [name, async (...args: never[]) => fn(...args)])) as unknown as Core);
  for (const heard of [true, false]) {
    const server = new Server();
    server.manages = true;
    const ben = await person(server, "ben");
    const ways: (AccountTor | undefined)[] = [];
    setXmppConnect(async (_domain, _server, tor) => {
      ways.push(tor);
      return server.connect();
    });
    setCurrentSpace(11, randomBytes(32));
    const to = `ben@${DOMAIN}`;
    const link = () => [...server.bound.entries()].find(([full]) => full.startsWith(`ann@${DOMAIN}`))![1];
    try {
      runXmpp();
      await until(() => xmppNow().loaded, "the account to load");
      await xmppSignIn(`ann@${DOMAIN}`, PASSWORD);
      await until(() => xmppNow().online, "the connection");
      await xmppSetPlain(to, true);
      // The server has it but its word of it is lost, or it never had it.
      if (heard) link().deaf = true;
      else link().dead = true;
      await xmppSend(to, "halfway");
      await until(() => !heard || server.seen.some((s) => s.includes("halfway")), "the server to have it");
      assert.equal(xmppNow().state!.chats[to].messages[0].state, "sending");
      await xmppSetTor("space");
      await until(() => xmppNow().online && ways.at(-1) === "space", "the other way");
      await until(() => xmppNow().state!.chats[to].messages[0].state === "sent", "the message sent");
      assert.deepEqual(ways, [...ways.slice(0, -1).map(() => "never"), "space"]);
      assert.ok(!link().heard.some((s) => s.name === "resume"));
      assert.equal(server.seen.filter((s) => s.includes("halfway")).length, 1);
    } finally {
      stopXmpp();
      setXmppConnect(undefined);
      setCurrentSpace(null);
      ben.connection.close();
    }
  }
});
