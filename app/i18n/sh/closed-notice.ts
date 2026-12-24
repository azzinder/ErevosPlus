// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Whether Matrix, XMPP and Nostr messages are told of while Erevos is closed on Sailfish OS
// (components/closed-notice.tsx), in Serbo-Croatian.
export const closedNotice: Record<string, string> = {
  "While Erevos is closed": "Dok je Erevos zatvoren",
  "Closed or behind another app, Erevos says only how many messages came on Matrix, never what, from whom or in which chat, and a call does not ring. For it the Matrix server tells this space's own server of each message, with no words in it: the Matrix server learns that server's address, and that server when messages come. Locking this space stops it.":
    "Zatvoren ili iza druge aplikacije, Erevos kaže samo koliko je poruka stiglo na Matrixu, nikad šta, od koga ni u kojem razgovoru, a poziv ne zvoni. Za to Matrix server javlja vlastitom serveru ovog prostora svaku poruku, bez ijedne njene riječi: Matrix server saznaje adresu tog servera, a taj server kad stižu poruke. Ako zaključate ovaj prostor, to prestaje.",
  "Closed or behind another app, Erevos says nothing of what comes on Matrix: it shows when Erevos opens.":
    "Zatvoren ili iza druge aplikacije, Erevos ne kaže ništa o onome što stiže na Matrixu: vidi se kad se Erevos otvori.",
  "Closed or behind another app, Erevos says only how many messages came on XMPP, never what, from whom or in which chat, and a call does not ring. For it the XMPP server tells this space's own server of each message while no app of the account is on, so Erevos leaves it soon after you go to another app: the XMPP server learns that server's name, and that server when messages come. Locking this space stops it.":
    "Zatvoren ili iza druge aplikacije, Erevos kaže samo koliko je poruka stiglo na XMPP-u, nikad šta, od koga ni u kojem razgovoru, a poziv ne zvoni. Za to XMPP server javlja vlastitom serveru ovog prostora svaku poruku dok nijedna aplikacija računa nije uključena, pa se Erevos odjavi s njega ubrzo nakon što odete u drugu aplikaciju: XMPP server saznaje ime tog servera, a taj server kad stižu poruke. Ako zaključate ovaj prostor, to prestaje.",
  "Closed or behind another app, Erevos says nothing of what comes on XMPP: it shows when Erevos opens.":
    "Zatvoren ili iza druge aplikacije, Erevos ne kaže ništa o onome što stiže na XMPP-u: vidi se kad se Erevos otvori.",
  "Closed or behind another app, Erevos says only how many private messages came on Nostr, never what or from whom. For it a small helper listens at your Nostr servers with your public key alone: it can open nothing, and the servers learn nothing new. What you write with this key in another app counts too, and a server that asks who reads is heard only while Erevos is open. Locking this space stops it.":
    "Zatvoren ili iza druge aplikacije, Erevos kaže samo koliko je privatnih poruka stiglo na Nostru, nikad šta ni od koga. Za to mali pomoćnik sluša na vašim Nostr serverima samo s vašim javnim ključem: ne može ništa otvoriti, a serveri ne saznaju ništa novo. Računa se i ono što ovim ključem napišete u drugoj aplikaciji, a server koji pita ko čita čuje se samo dok je Erevos otvoren. Ako zaključate ovaj prostor, to prestaje.",
  "Closed or behind another app, Erevos says nothing of what comes on Nostr: it shows when Erevos opens.":
    "Zatvoren ili iza druge aplikacije, Erevos ne kaže ništa o onome što stiže na Nostru: vidi se kad se Erevos otvori.",
};
