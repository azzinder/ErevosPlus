/*
 * SPDX-FileCopyrightText: 2026 azzinder
 * SPDX-License-Identifier: AGPL-3.0-or-later
 * Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.
 */

#ifndef EREVOS_WATCH_NOSTRWAIT_H
#define EREVOS_WATCH_NOSTRWAIT_H

#include <QByteArray>
#include <QJsonArray>
#include <QJsonObject>
#include <QList>
#include <QObject>
#include <QSet>
#include <QString>
#include <QTimer>

class WebSocket;

// Which of the Nostr messages for one key were heard of already, by id: the same message comes from
// each of the servers it was sent to, and again after a connection is made anew. The newest few
// thousand, in memory only.
class NostrHeard
{
public:
    /** Notes `id`; true when it was not heard of yet. */
    bool hear(const QByteArray &id);

private:
    QSet<QByteArray> m_ids;
    QList<QByteArray> m_order;
};

// A Nostr server where the space's Nostr key gets its messages (app/lib/nostr-dm.ts), listened to
// while Erevos+ is not in front: it asks for the messages addressed to that public key, as the app
// does, and only counts them. It has no secret key, so it opens none and cannot say who reads
// (NIP-42): a server that gives such messages only to who proves the key is not listened to here,
// and the app reads it when it opens.
//
// A sealed message (kind 1059) says a time up to two days before it was sent (NIP-17), so what came
// while there was no connection cannot be asked for by time. It asks for all of the last two days
// then, and tells of those not heard of yet; for that it first notes, a little after Erevos+ went
// out of sight, those there already, which Erevos+ itself read.
class NostrWait : public QObject
{
    Q_OBJECT

public:
    /** The messages of `kinds` addressed to the public key `key` (64 hex digits) at `url`, telling of those `heard` did not have. */
    NostrWait(const QString &url, const QString &key, const QList<int> &kinds, NostrHeard *heard, QObject *parent = nullptr);

    /** Goes on from where `was` had got to at the same server. */
    void goOnFrom(const NostrWait &was);

    void start();
    void halt();
    /** Makes the connection again: the network changed, or it said nothing for too long. */
    void again();
    /** From now on, what is there is noted anew, not told of: Erevos+ was in front and read it. */
    void forget();
    /** The phone woke for a moment: sees that the server still answers. */
    void beat();

signals:
    /** `count` messages came. */
    void came(int count);

private slots:
    void opened();
    void said(const QByteArray &frame);
    void failed(const QString &why);

private:
    void askStored();
    void event(const QString &subscription, const QJsonObject &event);
    void tellStored();
    void later(int ms);

    QString m_url;
    QString m_key;
    QList<int> m_kinds;
    NostrHeard *m_heard;
    WebSocket *m_socket = nullptr;
    QTimer m_retry;
    // The server took the connection and then says nothing.
    QTimer m_silent;
    // Until what was there already is noted, a little after the connection is made.
    QTimer m_settling;
    bool m_on = false;
    // Whether what was there as Erevos+ went out of sight is noted: from then on all else is told of.
    bool m_noted = false;
    // Whether the server said it gave all it had for what comes from now on: the rest comes live.
    bool m_live = false;
    // It was pinged, and nothing came from it since.
    bool m_pinged = false;
    int m_failures = 0;
    // What came among what is kept, told of together once the server says it gave it all.
    int m_stored = 0;
};

#endif
