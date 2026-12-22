// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

/**
 * Session's network on a computer, as the phone's (messenger/android SessionNet.kt): the service
 * nodes, onion paths of three of them, and the calls made through those paths (to a service node,
 * or to the file server). Nothing leaves except as an onion request, so no node sees both who asks
 * and what is asked. The seed nodes are trusted only with their own pinned certificates; the other
 * nodes use certificates made by themselves, and the onion layers carry the safety.
 *
 * A computer has no Tor yet: Session goes straight, or, when it must not (`required`), not at all.
 */

const crypto = require('node:crypto');
const fs = require('node:fs');
const https = require('node:https');
const path = require('node:path');

const SEEDS = ['https://seed1.getsession.org:4443', 'https://seed2.getsession.org:4443', 'https://seed3.getsession.org:4443'];
const SEED_PEMS = ['seed1.pem', 'seed2.pem', 'seed3.pem'];
const FILE_HOST = 'filev2.getsession.org';
const FILE_ED = 'b8eef9821445ae16e2e97ef8aa6fe782fd11ad5253cd6723b281341dba22e371';

class NetError extends Error {
  constructor(code, message) {
    super(`HTTP ${code}: ${message}`);
    this.code = code;
  }
}

class WrongSwarm extends Error {
  constructor() {
    super('wrong swarm');
  }
}

const shuffled = (list) => {
  const out = [...list];
  for (let i = out.length - 1; i > 0; i--) {
    const j = crypto.randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
};

const same = (a, b) => a.ip === b.ip && a.port === b.port && a.ed === b.ed;

class SessionNet {
  /**
   * @param {{ call(op: string, args?: object): any }} lib Session's library (lib.js)
   * @param {(line: string) => void} note the engine's log
   */
  constructor(lib, note = () => undefined) {
    this.lib = lib;
    this.note = note;
    this.pool = [];
    this.poolAt = 0;
    this.path = [];
    this.swarms = new Map();
    /** Network time minus this computer's, from the nodes. */
    this.clockOffset = 0;
    /** Nothing may go straight: with no door every request fails rather than leave unhidden. */
    this.mustHide = false;
    this.seedCa = SEED_PEMS.map((name) => fs.readFileSync(path.join(__dirname, name), 'utf8'));
  }

  now() {
    return Date.now() + this.clockOffset;
  }

  /**
   * Session's way out. A computer has no Tor door yet: `url` must be empty; with `required` nothing
   * goes at all (as the phone does while its door is missing).
   */
  setProxy(url, required) {
    if (url) {
      // Never straight in its place: nothing goes.
      this.mustHide = true;
      throw new Error('Tor is not on a computer yet: Session waits rather than go straight');
    }
    this.mustHide = !!required;
  }

  /** POST over TLS: to a seed (its pinned certificate, its name checked) or a node (any certificate). */
  post(url, body, seed) {
    if (this.mustHide) return Promise.reject(new Error('Tor is not ready: Session waits rather than go straight'));
    const u = new URL(url);
    return new Promise((resolve, reject) => {
      const req = https.request(
        {
          host: u.hostname,
          port: u.port || 443,
          path: `${u.pathname}${u.search}`,
          method: 'POST',
          headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': body.length },
          ...(seed ? { ca: this.seedCa } : { rejectUnauthorized: false, checkServerIdentity: () => undefined }),
          agent: false,
          timeout: 60_000,
        },
        (res) => {
          const parts = [];
          let size = 0;
          res.on('data', (d) => {
            size += d.length;
            if (size > 64 * 1024 * 1024) req.destroy(new Error('An answer too large'));
            else parts.push(d);
          });
          res.on('end', () => {
            const bytes = Buffer.concat(parts);
            if (res.statusCode < 200 || res.statusCode > 299) reject(new NetError(res.statusCode, bytes.toString('utf8').slice(0, 200)));
            else resolve(bytes);
          });
          res.on('error', reject);
        },
      );
      req.on('timeout', () => req.destroy(new Error('timed out')));
      req.on('error', reject);
      req.end(body);
    });
  }

  // ---- service nodes ----

  parseNodes(list, ipKey, portKey) {
    const out = [];
    for (const o of Array.isArray(list) ? list : []) {
      if (!o || typeof o !== 'object') continue;
      const ip = String(o[ipKey] ?? '');
      const port = Number.parseInt(String(o[portKey] ?? ''), 10);
      const ed = String(o.pubkey_ed25519 ?? '');
      const x = String(o.pubkey_x25519 ?? '');
      if (!ip || ip === '0.0.0.0' || !/^[0-9a-f]{64}$/.test(ed) || !/^[0-9a-f]{64}$/.test(x) || !(port > 0)) continue;
      out.push({ ip, port, ed, x });
    }
    return out;
  }

  async nodes() {
    if (this.pool.length >= 12 && Date.now() - this.poolAt < 2 * 60 * 60 * 1000) return this.pool;
    let last;
    for (const seed of shuffled(SEEDS)) {
      try {
        const req = { method: 'get_n_service_nodes', params: { active_only: true, fields: ['public_ip', 'storage_port', 'pubkey_x25519', 'pubkey_ed25519'] } };
        const r = JSON.parse((await this.post(`${seed}/json_rpc`, Buffer.from(JSON.stringify(req)), true)).toString('utf8'));
        const list = this.parseNodes(r?.result?.service_node_states, 'public_ip', 'storage_port');
        if (list.length >= 12) {
          this.pool = list;
          this.poolAt = Date.now();
          return this.pool;
        }
      } catch (e) {
        last = e;
        this.note(`seed ${seed}: ${e?.message ?? e}`);
      }
    }
    if (this.pool.length) return this.pool;
    throw last ?? new Error('no service nodes');
  }

  async pathAvoiding(target) {
    if (this.path.length === 3 && (!target || !this.path.some((n) => same(n, target)))) return this.path;
    const all = shuffled((await this.nodes()).filter((n) => !target || !same(n, target)));
    // Three nodes from three different networks where possible.
    const net = (n) => n.ip.slice(0, n.ip.lastIndexOf('.'));
    const chosen = [];
    for (const n of all) {
      if (!chosen.some((c) => net(c) === net(n))) chosen.push(n);
      if (chosen.length === 3) break;
    }
    this.path = chosen;
    return chosen;
  }

  dropPath() {
    this.path = [];
  }

  // ---- onion requests ----

  /** `plain` encrypted for the X25519 key `xHex`, with a key of its own made for it. */
  layer(plain, xHex) {
    const eph = this.lib.call('xPair');
    const shared = Buffer.from(this.lib.call('ecdh', { pk: xHex, sk: eph.secret }), 'hex');
    const key = crypto.createHmac('sha256', 'LOKI').update(shared).digest();
    shared.fill(0);
    return { ciphertext: gcm(plain, key), key, ephemeral: eph.public };
  }

  /** | 4 bytes little-endian length | ciphertext | json | */
  frame(ciphertext, json) {
    const j = Buffer.from(JSON.stringify(json));
    const head = Buffer.alloc(4);
    head.writeUInt32LE(ciphertext.length);
    return Buffer.concat([head, ciphertext, j]);
  }

  async onion(dest, payload, hops) {
    const inner = dest.node ? this.layer(this.frame(payload, { headers: '' }), dest.node.x) : this.layer(payload, dest.xHex);
    let layer = inner;
    let next = dest;
    for (const hop of [...hops].reverse()) {
      const info = next.node
        ? { destination: next.node.ed }
        : { host: next.host, target: '/oxen/v4/lsrpc', method: 'POST', protocol: 'http', port: 80 };
      info.ephemeral_key = layer.ephemeral;
      layer = this.layer(this.frame(layer.ciphertext, info), hop.x);
      next = { node: hop };
    }
    const guard = hops[0];
    const body = this.frame(layer.ciphertext, { ephemeral_key: layer.ephemeral });
    const raw = await this.post(`https://${guard.ip}:${guard.port}/onion_req/v2`, body, false);
    return { raw, key: inner.key };
  }

  /** A JSON-RPC call to one service node, through a path: the node's answer body. */
  async rpc(node, method, params) {
    let last;
    for (let i = 0; i < 3; i++) {
      const hops = await this.pathAvoiding(node);
      if (hops.length < 3) throw new Error('not enough service nodes');
      try {
        const req = Buffer.from(JSON.stringify({ method, params }));
        const { raw, key } = await this.onion({ node }, req, hops);
        const plain = ungcm(Buffer.from(raw.toString('utf8'), 'base64'), key);
        const r = JSON.parse(plain.toString('utf8'));
        const status = Number.isInteger(r?.status) ? r.status : 200;
        const bodyText = typeof r?.body === 'string' ? r.body : '';
        if (status === 406) {
          // Our clock is off: the node's time is in the answer.
          try {
            const t = Number(JSON.parse(bodyText)?.t);
            if (t > 0) this.clockOffset = t - Date.now();
          } catch {
            // No time in it.
          }
        }
        if (status === 421) throw new WrongSwarm();
        if (status < 200 || status > 299) throw new NetError(status, bodyText);
        let body = {};
        try {
          body = JSON.parse(bodyText) ?? {};
        } catch {
          body = {};
        }
        const t = Number(body?.t);
        if (t > 0) this.clockOffset = t - Date.now();
        return body;
      } catch (e) {
        if (e instanceof WrongSwarm) throw e;
        last = e;
        if (e instanceof NetError) {
          if (e.code === 502 || e.code === 503 || e.code === 504) this.dropPath();
          else if (e.code >= 400 && e.code <= 499 && e.code !== 406) throw e;
        } else this.dropPath();
      }
    }
    throw last ?? new Error('onion request failed');
  }

  /** An HTTP request to a server (the file server), through a path: { code, body }. */
  async server(host, edHex, method, endpoint, body, headers = {}) {
    const xHex = this.lib.call('xFromEd', { pk: edHex });
    const meta = Buffer.from(JSON.stringify({ endpoint, method, headers }));
    const parts = [Buffer.from(`l${meta.length}:`), meta];
    if (body) parts.push(Buffer.from(`${body.length}:`), body);
    parts.push(Buffer.from('e'));
    const payload = Buffer.concat(parts);
    let last;
    for (let i = 0; i < 3; i++) {
      const hops = await this.pathAvoiding(null);
      if (hops.length < 3) throw new Error('not enough service nodes');
      try {
        const { raw, key } = await this.onion({ host, xHex }, payload, hops);
        return bencodedReply(ungcm(raw, key));
      } catch (e) {
        last = e;
        this.dropPath();
      }
    }
    throw last ?? new Error('onion request failed');
  }

  // ---- swarms ----

  async swarm(pubkey) {
    const known = this.swarms.get(pubkey);
    if (known?.length) return known;
    const all = await this.nodes();
    const r = await this.rpc(all[crypto.randomInt(all.length)], 'get_snodes_for_pubkey', { pubkey });
    const list = this.parseNodes(r?.snodes, 'ip', 'port');
    this.swarms.set(pubkey, list);
    return list;
  }

  /** A call to some node of a swarm, trying others when one fails. */
  async toSwarm(pubkey, method, params) {
    let last;
    for (let i = 0; i < 3; i++) {
      const nodes = await this.swarm(pubkey);
      if (!nodes.length) {
        this.swarms.delete(pubkey);
        continue;
      }
      const n = nodes[crypto.randomInt(nodes.length)];
      try {
        return await this.rpc(n, method, params);
      } catch (e) {
        last = e;
        if (e instanceof WrongSwarm) this.swarms.delete(pubkey);
        else this.swarms.set(pubkey, nodes.filter((o) => !same(o, n)));
      }
    }
    throw last ?? new Error('swarm unreachable');
  }

  /** `count` different nodes, picked at random; fewer where fewer are known. */
  async someNodes(count) {
    return shuffled(await this.nodes()).slice(0, count);
  }
}

function gcm(plain, key) {
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv('aes-256-gcm', key, iv);
  return Buffer.concat([iv, c.update(plain), c.final(), c.getAuthTag()]);
}

function ungcm(data, key) {
  if (data.length < 12 + 16) throw new Error('An answer too short');
  const d = crypto.createDecipheriv('aes-256-gcm', key, data.subarray(0, 12));
  d.setAuthTag(data.subarray(data.length - 16));
  return Buffer.concat([d.update(data.subarray(12, data.length - 16)), d.final()]);
}

/** l<n>:<info json><m>:<body>e */
function bencodedReply(d) {
  let i = 1;
  const readLen = () => {
    const start = i;
    while (i < d.length && d[i] !== 0x3a) i++;
    if (i >= d.length) throw new Error('An answer that does not read');
    const n = Number.parseInt(d.subarray(start, i).toString('ascii'), 10);
    i++;
    if (!(n >= 0) || i + n > d.length) throw new Error('An answer that does not read');
    return n;
  };
  const infoLen = readLen();
  const info = JSON.parse(d.subarray(i, i + infoLen).toString('utf8'));
  i += infoLen;
  let body = Buffer.alloc(0);
  if (i < d.length && d[i] !== 0x65) {
    const n = readLen();
    body = Buffer.from(d.subarray(i, i + n));
  }
  return { code: Number.isInteger(info?.code) ? info.code : 200, body };
}

module.exports = { FILE_ED, FILE_HOST, NetError, SessionNet, WrongSwarm, bencodedReply };
