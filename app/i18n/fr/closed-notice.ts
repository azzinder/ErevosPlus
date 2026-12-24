// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Whether Matrix, XMPP and Nostr messages are told of while Erevos is closed on Sailfish OS
// (components/closed-notice.tsx), in French.
export const closedNotice: Record<string, string> = {
  "While Erevos is closed": "Quand Erevos est fermé",
  "Closed or behind another app, Erevos says only how many messages came on Matrix, never what, from whom or in which chat, and a call does not ring. For it the Matrix server tells this space's own server of each message, with no words in it: the Matrix server learns that server's address, and that server when messages come. Locking this space stops it.":
    "Fermé ou derrière une autre appli, Erevos dit seulement combien de messages sont arrivés sur Matrix, jamais quoi, de qui ni dans quelle discussion, et un appel ne sonne pas. Pour cela, le serveur Matrix signale chaque message au serveur propre à cet espace, sans aucun de ses mots : le serveur Matrix apprend l’adresse de ce serveur, et ce serveur quand des messages arrivent. Verrouiller cet espace l’arrête.",
  "Closed or behind another app, Erevos says nothing of what comes on Matrix: it shows when Erevos opens.":
    "Fermé ou derrière une autre appli, Erevos ne dit rien de ce qui arrive sur Matrix : cela s’affiche quand Erevos s’ouvre.",
  "Closed or behind another app, Erevos says only how many messages came on XMPP, never what, from whom or in which chat, and a call does not ring. For it the XMPP server tells this space's own server of each message while no app of the account is on, so Erevos leaves it soon after you go to another app: the XMPP server learns that server's name, and that server when messages come. Locking this space stops it.":
    "Fermé ou derrière une autre appli, Erevos dit seulement combien de messages sont arrivés sur XMPP, jamais quoi, de qui ni dans quelle discussion, et un appel ne sonne pas. Pour cela, le serveur XMPP signale chaque message au serveur propre à cet espace tant qu’aucune appli du compte n’est active ; Erevos s’en déconnecte donc peu après ton passage à une autre appli : le serveur XMPP apprend le nom de ce serveur, et ce serveur quand des messages arrivent. Verrouiller cet espace l’arrête.",
  "Closed or behind another app, Erevos says nothing of what comes on XMPP: it shows when Erevos opens.":
    "Fermé ou derrière une autre appli, Erevos ne dit rien de ce qui arrive sur XMPP : cela s’affiche quand Erevos s’ouvre.",
  "Closed or behind another app, Erevos says only how many private messages came on Nostr, never what or from whom. For it a small helper listens at your Nostr servers with your public key alone: it can open nothing, and the servers learn nothing new. What you write with this key in another app counts too, and a server that asks who reads is heard only while Erevos is open. Locking this space stops it.":
    "Fermé ou derrière une autre appli, Erevos dit seulement combien de messages privés sont arrivés sur Nostr, jamais quoi ni de qui. Pour cela, un petit assistant écoute sur tes serveurs Nostr avec ta seule clé publique : il ne peut rien ouvrir, et les serveurs n’apprennent rien de nouveau. Ce que tu écris avec cette clé dans une autre appli compte aussi, et un serveur qui demande qui lit n’est entendu que lorsque Erevos est ouvert. Verrouiller cet espace l’arrête.",
  "Closed or behind another app, Erevos says nothing of what comes on Nostr: it shows when Erevos opens.":
    "Fermé ou derrière une autre appli, Erevos ne dit rien de ce qui arrive sur Nostr : cela s’affiche quand Erevos s’ouvre.",
};
