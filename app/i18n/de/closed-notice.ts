// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Whether Matrix, XMPP and Nostr messages are told of while Erevos is closed on Sailfish OS
// (components/closed-notice.tsx), in German.
export const closedNotice: Record<string, string> = {
  "While Erevos is closed": "Während Erevos geschlossen ist",
  "Closed or behind another app, Erevos says only how many messages came on Matrix, never what, from whom or in which chat, and a call does not ring. For it the Matrix server tells this space's own server of each message, with no words in it: the Matrix server learns that server's address, and that server when messages come. Locking this space stops it.":
    "Geschlossen oder hinter einer anderen App sagt Erevos nur, wie viele Nachrichten auf Matrix kamen, nie was, von wem oder in welchem Chat, und ein Anruf klingelt nicht. Dafür meldet der Matrix-Server dem eigenen Server dieses Bereichs jede Nachricht, ohne ein Wort von ihr: Der Matrix-Server erfährt die Adresse dieses Servers, und dieser, wann Nachrichten kommen. Wird dieser Bereich gesperrt, hört das auf.",
  "Closed or behind another app, Erevos says nothing of what comes on Matrix: it shows when Erevos opens.":
    "Geschlossen oder hinter einer anderen App sagt Erevos nichts von dem, was auf Matrix kommt: Es zeigt sich, wenn Erevos sich öffnet.",
  "Closed or behind another app, Erevos says only how many messages came on XMPP, never what, from whom or in which chat, and a call does not ring. For it the XMPP server tells this space's own server of each message while no app of the account is on, so Erevos leaves it soon after you go to another app: the XMPP server learns that server's name, and that server when messages come. Locking this space stops it.":
    "Geschlossen oder hinter einer anderen App sagt Erevos nur, wie viele Nachrichten auf XMPP kamen, nie was, von wem oder in welchem Chat, und ein Anruf klingelt nicht. Dafür meldet der XMPP-Server dem eigenen Server dieses Bereichs jede Nachricht, solange keine App des Kontos an ist; deshalb meldet Erevos sich dort bald ab, wenn du zu einer anderen App gehst: Der XMPP-Server erfährt den Namen dieses Servers, und dieser, wann Nachrichten kommen. Wird dieser Bereich gesperrt, hört das auf.",
  "Closed or behind another app, Erevos says nothing of what comes on XMPP: it shows when Erevos opens.":
    "Geschlossen oder hinter einer anderen App sagt Erevos nichts von dem, was auf XMPP kommt: Es zeigt sich, wenn Erevos sich öffnet.",
  "Closed or behind another app, Erevos says only how many private messages came on Nostr, never what or from whom. For it a small helper listens at your Nostr servers with your public key alone: it can open nothing, and the servers learn nothing new. What you write with this key in another app counts too, and a server that asks who reads is heard only while Erevos is open. Locking this space stops it.":
    "Geschlossen oder hinter einer anderen App sagt Erevos nur, wie viele private Nachrichten auf Nostr kamen, nie was oder von wem. Dafür hört ein kleiner Helfer auf deinen Nostr-Servern zu, nur mit deinem öffentlichen Schlüssel: Er kann nichts öffnen, und die Server erfahren nichts Neues. Was du mit diesem Schlüssel in einer anderen App schreibst, zählt mit, und ein Server, der fragt, wer liest, wird nur gehört, solange Erevos offen ist. Wird dieser Bereich gesperrt, hört das auf.",
  "Closed or behind another app, Erevos says nothing of what comes on Nostr: it shows when Erevos opens.":
    "Geschlossen oder hinter einer anderen App sagt Erevos nichts von dem, was auf Nostr kommt: Es zeigt sich, wenn Erevos sich öffnet.",
};
