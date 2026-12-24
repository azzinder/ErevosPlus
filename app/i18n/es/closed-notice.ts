// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Whether Matrix, XMPP and Nostr messages are told of while Erevos is closed on Sailfish OS
// (components/closed-notice.tsx), in Spanish.
export const closedNotice: Record<string, string> = {
  "While Erevos is closed": "Mientras Erevos está cerrado",
  "Closed or behind another app, Erevos says only how many messages came on Matrix, never what, from whom or in which chat, and a call does not ring. For it the Matrix server tells this space's own server of each message, with no words in it: the Matrix server learns that server's address, and that server when messages come. Locking this space stops it.":
    "Cerrado o detrás de otra app, Erevos solo dice cuántos mensajes llegaron en Matrix, nunca qué, de quién ni en qué chat, y una llamada no suena. Para ello el servidor de Matrix avisa al servidor propio de este espacio de cada mensaje, sin ninguna palabra de él: el servidor de Matrix conoce la dirección de ese servidor, y ese servidor cuándo llegan mensajes. Si bloqueas este espacio, se detiene.",
  "Closed or behind another app, Erevos says nothing of what comes on Matrix: it shows when Erevos opens.":
    "Cerrado o detrás de otra app, Erevos no dice nada de lo que llega en Matrix: se ve cuando Erevos se abre.",
  "Closed or behind another app, Erevos says only how many messages came on XMPP, never what, from whom or in which chat, and a call does not ring. For it the XMPP server tells this space's own server of each message while no app of the account is on, so Erevos leaves it soon after you go to another app: the XMPP server learns that server's name, and that server when messages come. Locking this space stops it.":
    "Cerrado o detrás de otra app, Erevos solo dice cuántos mensajes llegaron en XMPP, nunca qué, de quién ni en qué chat, y una llamada no suena. Para ello el servidor de XMPP avisa al servidor propio de este espacio de cada mensaje mientras ninguna app de la cuenta está activa, así que Erevos se desconecta de él poco después de que pases a otra app: el servidor de XMPP conoce el nombre de ese servidor, y ese servidor cuándo llegan mensajes. Si bloqueas este espacio, se detiene.",
  "Closed or behind another app, Erevos says nothing of what comes on XMPP: it shows when Erevos opens.":
    "Cerrado o detrás de otra app, Erevos no dice nada de lo que llega en XMPP: se ve cuando Erevos se abre.",
  "Closed or behind another app, Erevos says only how many private messages came on Nostr, never what or from whom. For it a small helper listens at your Nostr servers with your public key alone: it can open nothing, and the servers learn nothing new. What you write with this key in another app counts too, and a server that asks who reads is heard only while Erevos is open. Locking this space stops it.":
    "Cerrado o detrás de otra app, Erevos solo dice cuántos mensajes privados llegaron en Nostr, nunca qué ni de quién. Para ello un pequeño ayudante escucha en tus servidores de Nostr solo con tu clave pública: no puede abrir nada, y los servidores no saben nada nuevo. Lo que escribes con esta clave en otra app también cuenta, y un servidor que pregunta quién lee solo se oye mientras Erevos está abierto. Si bloqueas este espacio, se detiene.",
  "Closed or behind another app, Erevos says nothing of what comes on Nostr: it shows when Erevos opens.":
    "Cerrado o detrás de otra app, Erevos no dice nada de lo que llega en Nostr: se ve cuando Erevos se abre.",
};
