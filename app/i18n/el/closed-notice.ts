// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

// Whether Matrix, XMPP and Nostr messages are told of while Erevos is closed on Sailfish OS
// (components/closed-notice.tsx), in Greek.
export const closedNotice: Record<string, string> = {
  "While Erevos is closed": "Όσο το Erevos είναι κλειστό",
  "Closed or behind another app, Erevos says only how many messages came on Matrix, never what, from whom or in which chat, and a call does not ring. For it the Matrix server tells this space's own server of each message, with no words in it: the Matrix server learns that server's address, and that server when messages come. Locking this space stops it.":
    "Κλειστό ή πίσω από άλλη εφαρμογή, το Erevos λέει μόνο πόσα μηνύματα ήρθαν στο Matrix, ποτέ τι, από ποιον ή σε ποια συνομιλία, και μια κλήση δεν χτυπά. Γι’ αυτό ο server του Matrix ειδοποιεί τον server που έχει αυτός ο χώρος για κάθε μήνυμα, χωρίς καμία λέξη του: ο server του Matrix μαθαίνει τη διεύθυνση εκείνου του server, κι εκείνος πότε έρχονται μηνύματα. Αν κλειδώσεις αυτόν τον χώρο, σταματά.",
  "Closed or behind another app, Erevos says nothing of what comes on Matrix: it shows when Erevos opens.":
    "Κλειστό ή πίσω από άλλη εφαρμογή, το Erevos δεν λέει τίποτα για όσα έρχονται στο Matrix: φαίνονται όταν ανοίξει.",
  "Closed or behind another app, Erevos says only how many messages came on XMPP, never what, from whom or in which chat, and a call does not ring. For it the XMPP server tells this space's own server of each message while no app of the account is on, so Erevos leaves it soon after you go to another app: the XMPP server learns that server's name, and that server when messages come. Locking this space stops it.":
    "Κλειστό ή πίσω από άλλη εφαρμογή, το Erevos λέει μόνο πόσα μηνύματα ήρθαν στο XMPP, ποτέ τι, από ποιον ή σε ποια συνομιλία, και μια κλήση δεν χτυπά. Γι’ αυτό ο server του XMPP ειδοποιεί τον server που έχει αυτός ο χώρος για κάθε μήνυμα, όσο καμία εφαρμογή του λογαριασμού δεν είναι συνδεδεμένη, οπότε το Erevos αποσυνδέεται λίγο αφού πας σε άλλη εφαρμογή: ο server του XMPP μαθαίνει το όνομα εκείνου του server, κι εκείνος πότε έρχονται μηνύματα. Αν κλειδώσεις αυτόν τον χώρο, σταματά.",
  "Closed or behind another app, Erevos says nothing of what comes on XMPP: it shows when Erevos opens.":
    "Κλειστό ή πίσω από άλλη εφαρμογή, το Erevos δεν λέει τίποτα για όσα έρχονται στο XMPP: φαίνονται όταν ανοίξει.",
  "Closed or behind another app, Erevos says only how many private messages came on Nostr, never what or from whom. For it a small helper listens at your Nostr servers with your public key alone: it can open nothing, and the servers learn nothing new. What you write with this key in another app counts too, and a server that asks who reads is heard only while Erevos is open. Locking this space stops it.":
    "Κλειστό ή πίσω από άλλη εφαρμογή, το Erevos λέει μόνο πόσα προσωπικά μηνύματα ήρθαν στο Nostr, ποτέ τι ή από ποιον. Γι’ αυτό ένας μικρός βοηθός ακούει στους servers του Nostr που έχεις, μόνο με το δημόσιο κλειδί σου: δεν μπορεί να ανοίξει τίποτα, και οι servers δεν μαθαίνουν τίποτα καινούργιο. Μετρούν και όσα γράφεις με αυτό το κλειδί από άλλη εφαρμογή, και ένας server που ρωτά ποιος διαβάζει ακούγεται μόνο όσο το Erevos είναι ανοιχτό. Αν κλειδώσεις αυτόν τον χώρο, σταματά.",
  "Closed or behind another app, Erevos says nothing of what comes on Nostr: it shows when Erevos opens.":
    "Κλειστό ή πίσω από άλλη εφαρμογή, το Erevos δεν λέει τίποτα για όσα έρχονται στο Nostr: φαίνονται όταν ανοίξει.",
};
