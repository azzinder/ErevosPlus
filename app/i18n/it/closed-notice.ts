// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Whether Matrix, XMPP and Nostr messages are told of while Erevos is closed on Sailfish OS
// (components/closed-notice.tsx), in Italian.
export const closedNotice: Record<string, string> = {
  "While Erevos is closed": "Mentre Erevos è chiuso",
  "Closed or behind another app, Erevos says only how many messages came on Matrix, never what, from whom or in which chat, and a call does not ring. For it the Matrix server tells this space's own server of each message, with no words in it: the Matrix server learns that server's address, and that server when messages come. Locking this space stops it.":
    "Chiuso o dietro un’altra app, Erevos dice solo quanti messaggi sono arrivati su Matrix, mai cosa, da chi o in quale chat, e una chiamata non squilla. Per questo il server Matrix avvisa il server proprio di questo spazio di ogni messaggio, senza nessuna sua parola: il server Matrix conosce l’indirizzo di quel server, e quel server quando arrivano messaggi. Se blocchi questo spazio, si ferma.",
  "Closed or behind another app, Erevos says nothing of what comes on Matrix: it shows when Erevos opens.":
    "Chiuso o dietro un’altra app, Erevos non dice nulla di ciò che arriva su Matrix: si vede quando Erevos si apre.",
  "Closed or behind another app, Erevos says only how many messages came on XMPP, never what, from whom or in which chat, and a call does not ring. For it the XMPP server tells this space's own server of each message while no app of the account is on, so Erevos leaves it soon after you go to another app: the XMPP server learns that server's name, and that server when messages come. Locking this space stops it.":
    "Chiuso o dietro un’altra app, Erevos dice solo quanti messaggi sono arrivati su XMPP, mai cosa, da chi o in quale chat, e una chiamata non squilla. Per questo il server XMPP avvisa il server proprio di questo spazio di ogni messaggio finché nessuna app dell’account è attiva, perciò Erevos se ne scollega poco dopo che passi a un’altra app: il server XMPP conosce il nome di quel server, e quel server quando arrivano messaggi. Se blocchi questo spazio, si ferma.",
  "Closed or behind another app, Erevos says nothing of what comes on XMPP: it shows when Erevos opens.":
    "Chiuso o dietro un’altra app, Erevos non dice nulla di ciò che arriva su XMPP: si vede quando Erevos si apre.",
  "Closed or behind another app, Erevos says only how many private messages came on Nostr, never what or from whom. For it a small helper listens at your Nostr servers with your public key alone: it can open nothing, and the servers learn nothing new. What you write with this key in another app counts too, and a server that asks who reads is heard only while Erevos is open. Locking this space stops it.":
    "Chiuso o dietro un’altra app, Erevos dice solo quanti messaggi privati sono arrivati su Nostr, mai cosa o da chi. Per questo un piccolo aiutante ascolta sui tuoi server Nostr solo con la tua chiave pubblica: non può aprire nulla, e i server non vengono a sapere nulla di nuovo. Conta anche ciò che scrivi con questa chiave in un’altra app, e un server che chiede chi legge si sente solo mentre Erevos è aperto. Se blocchi questo spazio, si ferma.",
  "Closed or behind another app, Erevos says nothing of what comes on Nostr: it shows when Erevos opens.":
    "Chiuso o dietro un’altra app, Erevos non dice nulla di ciò che arriva su Nostr: si vede quando Erevos si apre.",
};
