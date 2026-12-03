// SPDX-FileCopyrightText: 2026 azzinder
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// What Erevos+'s Session on a computer (desktop/session/) asks of Session's library: the same calls
// the phone makes through libsession-util-android (its JNI wrappers, for Session.kt, SessionNet.kt
// and SessionKeys.kt), each as one JSON call. Bytes go as hex (keys, ids) or base64 (messages,
// files). A group's three configs stay open here between calls, by a number.
//
//   char *erevos_session_call(const char *op, const char *json)  ->  {"ok": …} or {"error": "…"}
//   void erevos_session_free(void *text)

#include <cstdint>
#include <cstring>
#include <map>
#include <memory>
#include <mutex>
#include <optional>
#include <span>
#include <string>
#include <unordered_set>
#include <vector>

#include <nlohmann/json.hpp>
#include <oxenc/base64.h>
#include <oxenc/hex.h>
#include <sodium.h>

#include <session/attachments.hpp>
#include <session/config/groups/info.hpp>
#include <session/config/groups/keys.hpp>
#include <session/config/groups/members.hpp>
#include <session/curve25519.hpp>
#include <session/ed25519.hpp>
#include <session/hash.hpp>
#include <session/multi_encrypt.hpp>
#include <session/pro_backend.hpp>
#include <session/session_encrypt.hpp>
#include <session/session_protocol.hpp>

#if defined(_WIN32)
#define EREVOS_EXPORT extern "C" __declspec(dllexport)
#else
#define EREVOS_EXPORT extern "C" __attribute__((visibility("default")))
#endif

using json = nlohmann::json;
using bytes = std::vector<unsigned char>;
namespace groups = session::config::groups;

namespace {

std::string hexOf(std::span<const unsigned char> b) { return oxenc::to_hex(b.begin(), b.end()); }

std::string b64Of(std::span<const unsigned char> b) { return oxenc::to_base64(b.begin(), b.end()); }

bytes unhex(const json& a, const char* name, size_t want = 0) {
    std::string s = a.value(name, std::string{});
    if (s.size() % 2 || !oxenc::is_hex(s)) throw std::invalid_argument(std::string{name} + " is not hex");
    bytes out(s.size() / 2);
    oxenc::from_hex(s.begin(), s.end(), out.begin());
    if (want && out.size() != want) throw std::invalid_argument(std::string{name} + " is not " + std::to_string(want) + " bytes");
    return out;
}

bytes unb64(const std::string& s) {
    if (!oxenc::is_base64(s)) throw std::invalid_argument("not base64");
    bytes out;
    out.reserve(s.size() * 3 / 4);
    oxenc::from_base64(s.begin(), s.end(), std::back_inserter(out));
    return out;
}

bytes unb64(const json& a, const char* name) { return unb64(a.value(name, std::string{})); }

std::span<const unsigned char> span(const bytes& b) { return {b.data(), b.size()}; }

std::span<const std::byte> bspan(const bytes& b) { return {reinterpret_cast<const std::byte*>(b.data()), b.size()}; }

template <size_t N>
std::array<unsigned char, N> arr(const bytes& b) {
    if (b.size() != N) throw std::invalid_argument("wrong key size");
    std::array<unsigned char, N> out;
    std::copy(b.begin(), b.end(), out.begin());
    return out;
}

/** A group's three configs, open between calls. */
struct Group {
    std::unique_ptr<groups::Info> info;
    std::unique_ptr<groups::Members> members;
    std::unique_ptr<groups::Keys> keys;
    std::mutex lock;
};

std::mutex groupsLock;
std::map<int64_t, std::shared_ptr<Group>> open;
int64_t nextGroup = 1;

std::shared_ptr<Group> groupOf(const json& a) {
    std::lock_guard l{groupsLock};
    auto it = open.find(a.value("h", int64_t{0}));
    if (it == open.end()) throw std::invalid_argument("no such group open");
    return it->second;
}

/** Session Pro's backend key, which decoding checks a message's Pro proof against. */
const session::array_uc32& proKey() {
    static const session::array_uc32 key = [] {
        session::array_uc32 k{};
        std::copy(session::pro_backend::PUBKEY.begin(), session::pro_backend::PUBKEY.end(), k.begin());
        return k;
    }();
    return key;
}

json decoded(const session::DecodedEnvelope& d) {
    return {{"sender", hexOf(d.sender_x25519_pubkey)},
            {"ts", static_cast<int64_t>(d.envelope.timestamp.count())},
            {"content", b64Of(d.content_plaintext)}};
}

std::optional<bytes> optionalHex(const json& a, const char* name) {
    if (!a.contains(name) || !a[name].is_string() || a[name].get<std::string>().empty()) return std::nullopt;
    return unhex(a, name);
}

json members(groups::Members& m) {
    json out = json::array();
    for (auto& one : m) {
        out.push_back({{"id", one.session_id}, {"name", one.name}, {"admin", one.admin}, {"status", static_cast<int>(m.get_status(one))}});
    }
    return out;
}

json pushOf(session::config::ConfigBase& c) {
    if (!c.needs_push()) return nullptr;
    auto [seq, msgs, obsolete] = c.push();
    json list = json::array();
    for (auto& m : msgs) list.push_back(b64Of(m));
    return {{"seq", static_cast<int64_t>(seq)}, {"msgs", list}};
}

json groupCall(Group& g, const std::string& op, const json& a) {
    auto& info = *g.info;
    auto& mem = *g.members;
    auto& keys = *g.keys;
    if (op == "loadKey") {
        return keys.load_key_message(a.value("hash", std::string{}), span(unb64(a, "data")), a.value("ts", int64_t{0}), info, mem);
    }
    if (op == "mergeInfo" || op == "mergeMembers") {
        std::vector<std::pair<std::string, bytes>> list;
        for (auto& m : a.at("msgs")) list.emplace_back(m.value("hash", std::string{}), unb64(m.value("data", std::string{})));
        auto& c = op == "mergeInfo" ? static_cast<session::config::ConfigBase&>(info) : static_cast<session::config::ConfigBase&>(mem);
        auto merged = c.merge(list);
        return json(std::vector<std::string>(merged.begin(), merged.end()));
    }
    if (op == "dump") return {{"info", b64Of(info.dump())}, {"members", b64Of(mem.dump())}, {"keys", b64Of(keys.dump())}};
    if (op == "state") {
        json k = json::array();
        for (auto key : keys.group_keys()) k.push_back(hexOf(key));
        auto expiry = info.get_expiry_timer();
        auto name = info.get_name();
        return {{"name", name ? std::string{*name} : std::string{}},
                {"destroyed", info.is_destroyed()},
                {"expiry", expiry ? static_cast<int64_t>(expiry->count()) : int64_t{0}},
                {"generation", keys.current_generation()},
                {"keys", k},
                {"members", members(mem)}};
    }
    if (op == "encKey") return hexOf(keys.group_enc_key());
    if (op == "setName") { info.set_name(a.value("name", std::string{})); return true; }
    if (op == "setCreated") { info.set_created(a.value("secs", int64_t{0})); return true; }
    if (op == "member") {
        // One person's row: made when missing, changed as asked, kept.
        auto id = a.value("id", std::string{});
        auto m = mem.get_or_construct(id);
        if (a.contains("name") && a["name"].is_string()) m.set_name(a["name"].get<std::string>());
        auto what = a.value("set", std::string{});
        if (what == "invited") m.invite_status = groups::STATUS_NOT_SENT;
        else if (what == "inviteSent") m.set_invite_sent();
        else if (what == "inviteFailed") m.set_invite_failed();
        else if (what == "inviteAccepted") m.set_invite_accepted();
        else if (what == "promoted") m.set_promoted();
        else if (what == "promotionSent") m.set_promotion_sent();
        else if (what == "promotionFailed") m.set_promotion_failed();
        else if (what == "promotionAccepted") m.set_promotion_accepted();
        else if (!what.empty()) throw std::invalid_argument("no such change: " + what);
        mem.set(m);
        return true;
    }
    if (op == "erase") return mem.erase(a.value("id", std::string{}));
    if (op == "rekey") { keys.rekey(info, mem); return true; }
    if (op == "push") {
        auto pending = keys.pending_config();
        return {{"members", pushOf(mem)}, {"info", pushOf(info)}, {"keys", pending ? json(b64Of(*pending)) : json(nullptr)}};
    }
    if (op == "confirm") {
        std::unordered_set<std::string> hashes;
        for (auto& h : a.at("hashes")) hashes.insert(h.get<std::string>());
        auto& c = a.value("which", std::string{}) == "info" ? static_cast<session::config::ConfigBase&>(info) : static_cast<session::config::ConfigBase&>(mem);
        c.confirm_pushed(a.value("seq", int64_t{0}), hashes);
        return true;
    }
    if (op == "loadPending") {
        // The keys just stored, taken as stored (Session.kt pushConfigs).
        auto pending = keys.pending_config();
        if (!pending) return false;
        bytes copy(pending->begin(), pending->end());
        return keys.load_key_message(a.value("hash", std::string{}), span(copy), a.value("ts", int64_t{0}), info, mem);
    }
    if (op == "subSign") {
        auto auth = keys.swarm_subaccount_sign(span(unb64(a, "msg")), span(unhex(a, "auth")), false);
        return {{"subaccount", auth.subaccount}, {"subaccount_sig", auth.subaccount_sig}, {"signature", auth.signature}};
    }
    if (op == "makeSub") return b64Of(keys.swarm_make_subaccount(a.value("id", std::string{}), true, false));
    if (op == "subToken") return b64Of(keys.swarm_subaccount_token(a.value("id", std::string{}), true, false));
    if (op == "loadAdmin") { keys.load_admin_key(span(unhex(a, "sk", 64)), info, mem); return true; }
    throw std::invalid_argument("no such group call: " + op);
}

json call(const std::string& op, const json& a) {
    if (op == "keys") {
        // An account from its 16-byte seed, as SessionKeys.kt: the Ed25519 pair from the seed and 16
        // zero bytes, the X25519 pair from it, the id "05" and the X25519 public key.
        auto seed = unhex(a, "seed", 16);
        seed.resize(32, 0);
        auto [pk, sk] = session::ed25519::ed25519_key_pair(span(seed));
        sodium_memzero(seed.data(), seed.size());
        auto xpk = session::curve25519::to_curve25519_pubkey(pk);
        return {{"edSecret", hexOf(sk)}, {"edPublic", hexOf(pk)}, {"xPublic", hexOf(xpk)}};
    }
    if (op == "edFromSeed") {
        auto [pk, sk] = session::ed25519::ed25519_key_pair(span(unhex(a, "seed", 32)));
        return {{"secret", hexOf(sk)}, {"public", hexOf(pk)}};
    }
    if (op == "sign") return hexOf(session::ed25519::sign(span(unhex(a, "sk", 64)), span(unb64(a, "msg"))));
    if (op == "verify") {
        try {
            return session::ed25519::verify(span(unhex(a, "sig", 64)), span(unhex(a, "pk", 32)), span(unb64(a, "msg")));
        } catch (...) {
            return false;
        }
    }
    if (op == "xFromEd") return hexOf(session::curve25519::to_curve25519_pubkey(span(unhex(a, "pk", 32))));
    if (op == "xPair") {
        auto [pk, sk] = session::curve25519::curve25519_key_pair();
        return {{"public", hexOf(pk)}, {"secret", hexOf(sk)}};
    }
    if (op == "ecdh") {
        auto pk = unhex(a, "pk", 32);
        auto sk = unhex(a, "sk", 32);
        unsigned char shared[32];
        if (crypto_scalarmult(shared, sk.data(), pk.data()) != 0) throw std::invalid_argument("no shared secret");
        auto out = hexOf({shared, 32});
        sodium_memzero(shared, 32);
        sodium_memzero(sk.data(), sk.size());
        return out;
    }
    if (op == "hash32") {
        bytes out(32);
        session::hash::hash(std::span<unsigned char>{out.data(), out.size()}, span(unb64(a, "data")));
        return b64Of(out);
    }
    if (op == "encode1o1") {
        auto to = arr<33>(unhex(a, "to", 33));
        return b64Of(session::encode_for_1o1(span(unb64(a, "plain")), span(unhex(a, "sk", 64)), std::chrono::milliseconds{a.value("ts", int64_t{0})}, to, std::nullopt));
    }
    if (op == "encodeGroup") {
        auto group = arr<33>(unhex(a, "group", 33));
        auto key = unhex(a, "encKey", 32);
        session::cleared_uc32 enc;
        std::copy(key.begin(), key.end(), enc.begin());
        sodium_memzero(key.data(), key.size());
        return b64Of(session::encode_for_group(span(unb64(a, "plain")), span(unhex(a, "sk", 64)), std::chrono::milliseconds{a.value("ts", int64_t{0})}, group, enc, std::nullopt));
    }
    if (op == "decode1o1") {
        auto sk = unhex(a, "sk", 64);
        std::array<std::span<const uint8_t>, 1> keys = {span(sk)};
        session::DecodeEnvelopeKey key{.decrypt_keys = std::span(keys.data(), keys.size())};
        return decoded(session::decode_envelope(key, span(unb64(a, "data")), proKey()));
    }
    if (op == "decodeGroup") {
        auto group = unhex(a, "group", 32);
        std::vector<bytes> keyBytes;
        for (auto& k : a.at("keys")) {
            json one{{"k", k}};
            keyBytes.push_back(unhex(one, "k", 32));
        }
        std::vector<std::span<const uint8_t>> spans;
        for (auto& k : keyBytes) spans.push_back(span(k));
        session::DecodeEnvelopeKey key{.group_ed25519_pubkey = std::make_optional(span(group)), .decrypt_keys = std::span(spans.data(), spans.size())};
        return decoded(session::decode_envelope(key, span(unb64(a, "data")), proKey()));
    }
    if (op == "ons") {
        auto nonce = optionalHex(a, "nonce");
        auto cipher = unhex(a, "cipher");
        std::optional<std::span<const unsigned char>> n;
        if (nonce) n = span(*nonce);
        return session::decrypt_ons_response(a.value("name", std::string{}), span(cipher), n);
    }
    if (op == "attEncrypt") {
        auto seed = unhex(a, "seed", 32);
        auto plain = unb64(a, "plain");
        auto [cipher, key] = session::attachment::encrypt(bspan(seed), bspan(plain), session::attachment::Domain::ATTACHMENT);
        sodium_memzero(seed.data(), seed.size());
        return {{"key", hexOf({reinterpret_cast<const unsigned char*>(key.data()), key.size()})},
                {"data", b64Of({reinterpret_cast<const unsigned char*>(cipher.data()), cipher.size()})}};
    }
    if (op == "attDecrypt") {
        auto key = unhex(a, "key", session::attachment::ENCRYPT_KEY_SIZE);
        auto cipher = unb64(a, "data");
        auto plain = session::attachment::decrypt(bspan(cipher), std::span<const std::byte, session::attachment::ENCRYPT_KEY_SIZE>{reinterpret_cast<const std::byte*>(key.data()), session::attachment::ENCRYPT_KEY_SIZE});
        return b64Of({reinterpret_cast<const unsigned char*>(plain.data()), plain.size()});
    }
    if (op == "multiEncrypt") {
        std::vector<bytes> msgs, to;
        for (auto& m : a.at("messages")) msgs.push_back(unb64(m.get<std::string>()));
        for (auto& r : a.at("recipients")) {
            json one{{"k", r}};
            to.push_back(unhex(one, "k", 32));
        }
        if (msgs.size() != to.size()) throw std::invalid_argument("messages and recipients differ");
        std::vector<std::span<const unsigned char>> ms, rs;
        for (auto& m : msgs) ms.push_back(span(m));
        for (auto& r : to) rs.push_back(span(r));
        std::array<unsigned char, 24> nonce;
        randombytes_buf(nonce.data(), nonce.size());
        return b64Of(session::encrypt_for_multiple_simple(ms, rs, span(unhex(a, "sk", 64)), a.value("domain", std::string{}), std::span<const unsigned char>{nonce.data(), nonce.size()}));
    }
    if (op == "multiDecrypt") {
        auto out = session::decrypt_for_multiple_simple(span(unb64(a, "data")), span(unhex(a, "sk", 64)), span(unhex(a, "sender", 32)), a.value("domain", std::string{}));
        return out ? json(b64Of(*out)) : json(nullptr);
    }
    if (op == "groupOpen") {
        auto user = unhex(a, "sk", 64);
        auto pub = unhex(a, "pub", 32);
        auto admin = optionalHex(a, "admin");
        auto dumpOf = [&](const char* name) -> std::optional<bytes> {
            auto s = a.value(name, std::string{});
            if (s.empty()) return std::nullopt;
            return unb64(s);
        };
        auto dInfo = dumpOf("dInfo"), dMembers = dumpOf("dMembers"), dKeys = dumpOf("dKeys");
        std::optional<std::span<const unsigned char>> sk;
        if (admin) sk = span(*admin);
        auto sp = [](const std::optional<bytes>& b) -> std::optional<std::span<const unsigned char>> {
            if (!b) return std::nullopt;
            return std::span<const unsigned char>{b->data(), b->size()};
        };
        auto g = std::make_shared<Group>();
        g->info = std::make_unique<groups::Info>(span(pub), sk, sp(dInfo));
        g->members = std::make_unique<groups::Members>(span(pub), sk, sp(dMembers));
        g->keys = std::make_unique<groups::Keys>(span(user), span(pub), sk, sp(dKeys), *g->info, *g->members);
        sodium_memzero(user.data(), user.size());
        std::lock_guard l{groupsLock};
        auto h = nextGroup++;
        open[h] = g;
        return h;
    }
    if (op == "groupClose") {
        std::lock_guard l{groupsLock};
        open.erase(a.value("h", int64_t{0}));
        return true;
    }
    if (op == "groupCall") {
        auto g = groupOf(a);
        std::lock_guard l{g->lock};
        return groupCall(*g, a.value("op", std::string{}), a);
    }
    if (op == "groupCloseAll") {
        std::lock_guard l{groupsLock};
        open.clear();
        return true;
    }
    throw std::invalid_argument("no such call: " + op);
}

char* text(const std::string& s) {
    auto* out = static_cast<char*>(std::malloc(s.size() + 1));
    if (!out) return nullptr;
    std::memcpy(out, s.c_str(), s.size() + 1);
    return out;
}

}  // namespace

EREVOS_EXPORT char* erevos_session_call(const char* op, const char* args) {
    try {
        if (sodium_init() < 0) throw std::runtime_error("libsodium does not start");
        auto a = json::parse(args && *args ? args : "{}");
        // A name from a group's config need not be UTF-8: written with stand-ins, never refused.
        return text(json{{"ok", call(op ? op : "", a)}}.dump(-1, ' ', false, json::error_handler_t::replace));
    } catch (const std::exception& e) {
        return text(json{{"error", std::string{e.what()}}}.dump(-1, ' ', false, json::error_handler_t::replace));
    } catch (...) {
        return text(R"({"error":"unknown failure"})");
    }
}

EREVOS_EXPORT void erevos_session_free(void* p) { std::free(p); }
