// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

/**
 * Session's messages (SessionProtos.proto in libsession-util, proto2), the part Erevos+ reads and
 * writes, as the phone does with their Java classes (Session.kt): encoded and decoded here, field
 * by field, with nothing else on the wire. Fields not named here are skipped when read.
 *
 * Each message is { field: [number, type, repeated?, message?] }; a value read is a plain object,
 * with absent fields left out (so `'x' in o` is the phone's hasX()). Whole numbers are JavaScript
 * numbers (timestamps in ms fit), fixed64 ids too.
 */

const M = {};

M.LokiProfile = { displayName: [1, 'string'], profilePicture: [2, 'string'], lastUpdateSeconds: [3, 'uint64'] };
M.QuotedAttachment = { contentType: [1, 'string'], fileName: [2, 'string'], flags: [4, 'uint32'] };
M.Quote = { id: [1, 'uint64'], author: [2, 'string'], text: [3, 'string'], attachments: [4, 'message', true, 'QuotedAttachment'] };
M.Reaction = { id: [1, 'uint64'], author: [2, 'string'], emoji: [3, 'string'], action: [4, 'enum'] };
M.AttachmentPointer = {
  id: [1, 'fixed64'],
  contentType: [2, 'string'],
  key: [3, 'bytes'],
  size: [4, 'uint32'],
  thumbnail: [5, 'bytes'],
  digest: [6, 'bytes'],
  fileName: [7, 'string'],
  flags: [8, 'uint32'],
  width: [9, 'uint32'],
  height: [10, 'uint32'],
  caption: [11, 'string'],
  url: [101, 'string'],
};
M.GroupUpdateInviteMessage = { groupSessionId: [1, 'string'], name: [2, 'string'], memberAuthData: [3, 'bytes'], adminSignature: [4, 'bytes'] };
M.GroupUpdatePromoteMessage = { groupIdentitySeed: [1, 'bytes'], name: [2, 'string'] };
M.GroupUpdateInfoChangeMessage = { type: [1, 'enum'], updatedName: [2, 'string'], updatedExpiration: [3, 'uint32'], adminSignature: [4, 'bytes'] };
M.GroupUpdateMemberChangeMessage = { type: [1, 'enum'], memberSessionIds: [2, 'string', true], historyShared: [3, 'bool'], adminSignature: [4, 'bytes'] };
M.GroupUpdateMemberLeftMessage = {};
M.GroupUpdateMemberLeftNotificationMessage = {};
M.GroupUpdateInviteResponseMessage = { isApproved: [1, 'bool'] };
M.GroupUpdateMessage = {
  inviteMessage: [1, 'message', false, 'GroupUpdateInviteMessage'],
  infoChangeMessage: [2, 'message', false, 'GroupUpdateInfoChangeMessage'],
  memberChangeMessage: [3, 'message', false, 'GroupUpdateMemberChangeMessage'],
  promoteMessage: [4, 'message', false, 'GroupUpdatePromoteMessage'],
  memberLeftMessage: [5, 'message', false, 'GroupUpdateMemberLeftMessage'],
  inviteResponse: [6, 'message', false, 'GroupUpdateInviteResponseMessage'],
  memberLeftNotificationMessage: [8, 'message', false, 'GroupUpdateMemberLeftNotificationMessage'],
};
M.DataMessage = {
  body: [1, 'string'],
  attachments: [2, 'message', true, 'AttachmentPointer'],
  flags: [4, 'uint32'],
  profileKey: [6, 'bytes'],
  timestamp: [7, 'uint64'],
  quote: [8, 'message', false, 'Quote'],
  reaction: [11, 'message', false, 'Reaction'],
  profile: [101, 'message', false, 'LokiProfile'],
  syncTarget: [105, 'string'],
  groupUpdateMessage: [120, 'message', false, 'GroupUpdateMessage'],
};
M.CallMessage = { type: [1, 'enum'], sdps: [2, 'string', true], sdpMLineIndexes: [3, 'uint32', true], sdpMids: [4, 'string', true], uuid: [5, 'string'] };
M.UnsendRequest = { timestamp: [1, 'uint64'], author: [2, 'string'] };
M.ReceiptMessage = { type: [1, 'enum'], timestamp: [2, 'uint64', true] };
M.MessageRequestResponse = { isApproved: [1, 'bool'], profileKey: [2, 'bytes'], profile: [3, 'message', false, 'LokiProfile'] };
M.Content = {
  dataMessage: [1, 'message', false, 'DataMessage'],
  callMessage: [3, 'message', false, 'CallMessage'],
  receiptMessage: [5, 'message', false, 'ReceiptMessage'],
  unsendRequest: [9, 'message', false, 'UnsendRequest'],
  messageRequestResponse: [10, 'message', false, 'MessageRequestResponse'],
  expirationType: [12, 'enum'],
  expirationTimer: [13, 'uint32'],
  sigTimestamp: [15, 'uint64'],
};

// Enums as Session.kt names them.
const ENUMS = {
  REACT: 0,
  REMOVE: 1,
  DELETE_AFTER_READ: 1,
  DELETE_AFTER_SEND: 2,
  NAME: 1,
  AVATAR: 2,
  DISAPPEARING_MESSAGES: 3,
  ADDED: 1,
  REMOVED: 2,
  PROMOTED: 3,
  PRE_OFFER: 6,
  OFFER: 1,
  ANSWER: 2,
  ICE_CANDIDATES: 4,
  END_CALL: 5,
  EXPIRATION_TIMER_UPDATE: 2,
  VOICE_MESSAGE: 1,
};

const VARINT = 0;
const I64 = 1;
const LEN = 2;
const I32 = 5;

function wireOf(type) {
  if (type === 'fixed64') return I64;
  if (type === 'string' || type === 'bytes' || type === 'message') return LEN;
  return VARINT;
}

function varint(out, value) {
  let v = BigInt.asUintN(64, BigInt(value));
  while (v >= 0x80n) {
    out.push(Number(v & 0x7fn) | 0x80);
    v >>= 7n;
  }
  out.push(Number(v));
}

/** `obj` as message `name`, encoded. */
function encode(name, obj) {
  const schema = M[name];
  if (!schema) throw new Error(`No such message: ${name}`);
  const out = [];
  // In field-number order, as protobuf writes them.
  const fields = Object.entries(schema).sort((a, b) => a[1][0] - b[1][0]);
  for (const [field, [number, type, repeated, inner]] of fields) {
    if (!(field in obj) || obj[field] === undefined || obj[field] === null) continue;
    const values = repeated ? obj[field] : [obj[field]];
    for (const value of values) {
      varint(out, (number << 3) | wireOf(type));
      if (type === 'string' || type === 'bytes' || type === 'message') {
        const bytes = type === 'string' ? Buffer.from(String(value), 'utf8') : type === 'bytes' ? Buffer.from(value) : encode(inner, value);
        varint(out, bytes.length);
        for (const b of bytes) out.push(b);
      } else if (type === 'fixed64') {
        const b = Buffer.alloc(8);
        b.writeBigUInt64LE(BigInt.asUintN(64, BigInt(value)));
        for (const x of b) out.push(x);
      } else if (type === 'bool') {
        varint(out, value ? 1 : 0);
      } else {
        varint(out, value);
      }
    }
  }
  return Buffer.from(out);
}

/** Message `name` from `bytes`. Throws on bytes that do not read. */
function decode(name, bytes) {
  const schema = M[name];
  if (!schema) throw new Error(`No such message: ${name}`);
  const byNumber = new Map(Object.entries(schema).map(([field, spec]) => [spec[0], [field, ...spec.slice(1)]]));
  const buf = Buffer.from(bytes);
  const obj = {};
  let at = 0;
  const readVarint = () => {
    let v = 0n;
    let shift = 0n;
    for (;;) {
      if (at >= buf.length) throw new Error('A message cut short');
      const b = buf[at++];
      v |= BigInt(b & 0x7f) << shift;
      if (!(b & 0x80)) break;
      shift += 7n;
      if (shift > 63n) throw new Error('A number too long');
    }
    return v;
  };
  while (at < buf.length) {
    const key = Number(readVarint());
    const number = key >>> 3;
    const wire = key & 7;
    let raw;
    if (wire === VARINT) raw = readVarint();
    else if (wire === I64) {
      if (at + 8 > buf.length) throw new Error('A message cut short');
      raw = buf.readBigUInt64LE(at);
      at += 8;
    } else if (wire === LEN) {
      const n = Number(readVarint());
      if (at + n > buf.length) throw new Error('A message cut short');
      raw = buf.subarray(at, at + n);
      at += n;
    } else if (wire === I32) {
      if (at + 4 > buf.length) throw new Error('A message cut short');
      raw = buf.readUInt32LE(at);
      at += 4;
    } else throw new Error(`A field that does not read (${wire})`);
    const spec = byNumber.get(number);
    if (!spec) continue;
    const [field, type, repeated, inner] = spec;
    const values = [];
    if (repeated && wire === LEN && type !== 'string' && type !== 'bytes' && type !== 'message') {
      // Packed numbers.
      let p = 0;
      while (p < raw.length) {
        let v = 0n;
        let shift = 0n;
        for (;;) {
          if (p >= raw.length) throw new Error('A message cut short');
          const b = raw[p++];
          v |= BigInt(b & 0x7f) << shift;
          if (!(b & 0x80)) break;
          shift += 7n;
          if (shift > 63n) throw new Error('A number too long');
        }
        values.push(Number(v));
      }
    } else if (type === 'string') values.push(Buffer.from(raw).toString('utf8'));
    else if (type === 'bytes') values.push(Buffer.from(raw));
    else if (type === 'message') values.push(decode(inner, raw));
    else if (type === 'bool') values.push(raw !== 0n);
    else values.push(Number(BigInt.asUintN(64, BigInt(raw))));
    if (repeated) obj[field] = [...(obj[field] ?? []), ...values];
    else obj[field] = values[values.length - 1];
  }
  return obj;
}

module.exports = { ENUMS, MESSAGES: M, decode, encode };
