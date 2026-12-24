// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

#include "nostrwait.h"

#include "testms.h"
#include "websocket.h"

#include <QDateTime>
#include <QJsonDocument>
#include <QJsonValue>
#include <QUrl>

namespace {

// A sealed message, and an old private one (NIP-04), which says who wrote it.
const int SealedKind = 1059;
const int OldKind = 4;
// How far back a sealed message's time may be set (NIP-17), with some room for clocks; and how old
// one may say it is and still be new: past that a server gives again what it kept.
const qint64 BackSeconds = 2 * 24 * 3600 + 3600;
// The most ids remembered, and the most kept messages asked for at once.
const int MostHeard = 5000;
const int MostStored = 200;
// The most one message of the server may be: a sealed message holds some 64 KB of text, twice sealed.
const int MostMessage = 1024 * 1024;
// How long after the connection is made what was there already is noted: a quick look at another
// app and back asks for nothing.
const int SettleMs = 20 * 1000;
const int SilentMs = 30 * 1000;
const int MostPause = 5 * 60 * 1000;
// The pause for a server that gives these messages only to who proves the key.
const int LongPause = 60 * 60 * 1000;

const char Live[] = "live";
const char Stored[] = "kept";

QByteArray frame(const QJsonArray &said)
{
    return QJsonDocument(said).toJson(QJsonDocument::Compact);
}

/** The bytes of an event's id, or nothing for what is none. */
QByteArray idOf(const QJsonObject &event)
{
    const QByteArray text = event.value(QStringLiteral("id")).toString().toLatin1();
    const QByteArray id = QByteArray::fromHex(text);
    return text.size() == 64 && id.size() == 32 ? id : QByteArray();
}

bool addressedTo(const QJsonObject &event, const QString &key)
{
    for (const QJsonValue &tag : event.value(QStringLiteral("tags")).toArray()) {
        const QJsonArray parts = tag.toArray();
        if (parts.size() >= 2 && parts[0].toString() == QLatin1String("p") && parts[1].toString() == key) return true;
    }
    return false;
}

} // namespace

bool NostrHeard::hear(const QByteArray &id)
{
    if (m_ids.contains(id)) return false;
    m_ids.insert(id);
    m_order.append(id);
    if (m_order.size() > MostHeard) m_ids.remove(m_order.takeFirst());
    return true;
}

NostrWait::NostrWait(const QString &url, const QString &key, const QList<int> &kinds, NostrHeard *heard, QObject *parent)
    : QObject(parent)
    , m_url(url.trimmed())
    , m_key(key)
    , m_kinds(kinds)
    , m_heard(heard)
{
    m_retry.setSingleShot(true);
    connect(&m_retry, &QTimer::timeout, this, &NostrWait::start);
    m_silent.setSingleShot(true);
    m_silent.setInterval(testMs("EREVOS_WATCH_TEST_SILENT", SilentMs));
    connect(&m_silent, &QTimer::timeout, this, [this]() { failed(QStringLiteral("no answer")); });
    m_settling.setSingleShot(true);
    m_settling.setInterval(testMs("EREVOS_WATCH_TEST_SETTLE", SettleMs));
    connect(&m_settling, &QTimer::timeout, this, &NostrWait::askStored);
}

void NostrWait::goOnFrom(const NostrWait &was)
{
    if (was.m_url == m_url && was.m_key == m_key && was.m_kinds == m_kinds) m_noted = was.m_noted;
}

void NostrWait::start()
{
    m_on = true;
    if (m_socket || m_retry.isActive()) return;
    m_live = false;
    m_pinged = false;
    m_stored = 0;
    m_socket = new WebSocket(QUrl(m_url), QByteArray(), MostMessage, this);
    connect(m_socket, &WebSocket::opened, this, &NostrWait::opened);
    connect(m_socket, &WebSocket::text, this, &NostrWait::said);
    connect(m_socket, &WebSocket::pong, this, [this]() { m_pinged = false; });
    connect(m_socket, &WebSocket::failed, this, &NostrWait::failed);
    m_silent.start();
    m_socket->open();
}

void NostrWait::halt()
{
    m_on = false;
    m_retry.stop();
    m_silent.stop();
    m_settling.stop();
    if (!m_socket) return;
    m_socket->disconnect(this);
    m_socket->close();
    m_socket->deleteLater();
    m_socket = nullptr;
}

void NostrWait::again()
{
    if (!m_on) return;
    halt();
    m_failures = 0;
    start();
}

void NostrWait::forget()
{
    m_noted = false;
}

void NostrWait::beat()
{
    if (!m_socket || !m_socket->isOpen()) return;
    if (m_pinged) {
        again();
        return;
    }
    m_pinged = true;
    m_socket->ping();
}

void NostrWait::opened()
{
    // What comes from now on, and nothing kept (limit 0).
    QJsonArray kinds;
    for (int kind : m_kinds) kinds.append(kind);
    QJsonObject filter;
    filter.insert(QStringLiteral("kinds"), kinds);
    filter.insert(QStringLiteral("#p"), QJsonArray{m_key});
    filter.insert(QStringLiteral("limit"), 0);
    m_socket->sendText(frame(QJsonArray{QStringLiteral("REQ"), QString::fromLatin1(Live), filter}));
    // What came while there was no connection, now; or, the first time, what is there already.
    if (m_noted)
        askStored();
    else
        m_settling.start();
}

void NostrWait::askStored()
{
    if (!m_socket || !m_socket->isOpen()) return;
    QJsonArray kinds;
    for (int kind : m_kinds) kinds.append(kind);
    QJsonObject filter;
    filter.insert(QStringLiteral("kinds"), kinds);
    filter.insert(QStringLiteral("#p"), QJsonArray{m_key});
    filter.insert(QStringLiteral("since"), double(QDateTime::currentMSecsSinceEpoch() / 1000 - BackSeconds));
    filter.insert(QStringLiteral("limit"), MostStored);
    m_stored = 0;
    m_socket->sendText(frame(QJsonArray{QStringLiteral("REQ"), QString::fromLatin1(Stored), filter}));
}

void NostrWait::said(const QByteArray &text)
{
    m_pinged = false;
    const QJsonArray said = QJsonDocument::fromJson(text).array();
    const QString type = said.at(0).toString();
    const QString subscription = said.at(1).toString();
    if (type == QLatin1String("EVENT")) {
        event(subscription, said.at(2).toObject());
    } else if (type == QLatin1String("EOSE") && subscription == QLatin1String(Live)) {
        m_silent.stop();
        m_live = true;
        m_failures = 0;
        tellStored();
    } else if (type == QLatin1String("EOSE") && subscription == QLatin1String(Stored)) {
        m_noted = true;
        tellStored();
        m_socket->sendText(frame(QJsonArray{QStringLiteral("CLOSE"), QString::fromLatin1(Stored)}));
    } else if (type == QLatin1String("CLOSED") && subscription == QLatin1String(Live)) {
        const QString why = said.at(2).toString();
        failed(why.startsWith(QLatin1String("auth-required:")) || why.startsWith(QLatin1String("restricted:")) ? QStringLiteral("asks who reads") : QStringLiteral("closed"));
    }
}

void NostrWait::event(const QString &subscription, const QJsonObject &event)
{
    const int kind = event.value(QStringLiteral("kind")).toInt(-1);
    const QByteArray id = idOf(event);
    if (id.isEmpty() || !m_kinds.contains(kind) || !addressedTo(event, m_key)) return;
    if (kind == OldKind && event.value(QStringLiteral("pubkey")).toString() == m_key) return;
    if (!m_heard->hear(id)) return;
    if (subscription == QLatin1String(Live) && m_live) {
        // Given again by someone, long after it was sent: the app has it.
        const qint64 at = qint64(event.value(QStringLiteral("created_at")).toDouble());
        if (at < QDateTime::currentMSecsSinceEpoch() / 1000 - BackSeconds) return;
        emit came(1);
    } else if (m_noted) {
        ++m_stored;
    }
}

void NostrWait::tellStored()
{
    const int count = m_stored;
    m_stored = 0;
    if (count > 0) emit came(count);
}

void NostrWait::failed(const QString &why)
{
    m_silent.stop();
    m_settling.stop();
    if (m_socket) {
        m_socket->disconnect(this);
        m_socket->close();
        m_socket->deleteLater();
        m_socket = nullptr;
    }
    // What it gave before it ended is heard of already.
    tellStored();
    if (!m_on) return;
    qInfo("erevos-watch: a connection to a Nostr server failed (%s)", qPrintable(why));
    ++m_failures;
    if (why == QLatin1String("asks who reads"))
        later(LongPause);
    else
        later(qMin(MostPause, 5000 << qMin(m_failures, 6)));
}

void NostrWait::later(int ms)
{
    m_retry.start(testMs("EREVOS_WATCH_TEST_PAUSE", ms));
}
