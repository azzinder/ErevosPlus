// SPDX-FileCopyrightText: 2026 azzinder
//
// SPDX-License-Identifier: AGPL-3.0-or-later

package core

import (
	"strings"
	"testing"
	"time"

	waTypes "go.mau.fi/whatsmeow/types"
	"go.mau.fi/whatsmeow/types/events"
)

// A chat read here stays read when Meta sends it again with an older read
// mark, also after a restart; something after the read makes it unread again.
func TestReadHereKept(t *testing.T) {
	dir := t.TempDir()
	e := NewEngine(dir, nil)
	e.mu.Lock()
	if !e.unreadAfter(7, 100, 200) {
		t.Fatal("never read here: Meta's word counts")
	}
	e.readHere(250, 7, 8)
	if e.unreadAfter(7, 100, 200) || e.unreadAfter(8, 100, 250) {
		t.Fatal("read here after its last activity: not unread")
	}
	if !e.unreadAfter(7, 100, 300) {
		t.Fatal("activity after the read: unread")
	}
	e.readHere(200, 7)
	e.mu.Unlock()

	again := NewEngine(dir, nil)
	again.mu.Lock()
	defer again.mu.Unlock()
	if again.readMark(7) != 250 || again.readMark(8) != 250 || again.readMark(9) != 0 {
		t.Fatalf("read marks after a restart: %v", again.readMs)
	}
	if again.unreadAfter(7, 100, 240) {
		t.Fatal("after a restart, a chat read here is still read")
	}
}

// Read while not connected (Erevos just started): kept all the same, and Meta
// is told once connected.
func TestReadWhileNotConnected(t *testing.T) {
	dir := t.TempDir()
	e := NewEngine(dir, &quiet{})
	e.mu.Lock()
	e.threads[7] = &Thread{Key: 7, LastMs: 500, Unread: true}
	e.mu.Unlock()
	if err := e.markRead(7); err != nil {
		t.Fatal(err)
	}
	e.mu.Lock()
	defer e.mu.Unlock()
	if e.threads[7].Unread || !e.pendingRead[7] {
		t.Fatalf("unread=%v pending=%v", e.threads[7].Unread, e.pendingRead)
	}
	if e.unreadAfter(7, 100, 500) {
		t.Fatal("Meta's older mark as it connects makes it unread again")
	}
	again := NewEngine(dir, &quiet{})
	again.mu.Lock()
	defer again.mu.Unlock()
	if again.unreadAfter(7, 100, 500) {
		t.Fatal("after a restart it is unread again")
	}
}

// Our own reads on another device read the encrypted messages here too.
func TestOwnReadElsewhere(t *testing.T) {
	e := NewEngine(t.TempDir(), &quiet{})
	e.mu.Lock()
	e.threads[7] = &Thread{Key: 7, LastMs: 900, Unread: true}
	e.unreadWA[7] = []string{"a", "b"}
	e.sent["b"] = &Message{ID: "b", Ms: 900}
	e.mu.Unlock()
	chat := waTypes.JID{User: "7", Server: waTypes.MessengerServer}
	e.onReceipt(&events.Receipt{MessageSource: waTypes.MessageSource{Chat: chat, IsFromMe: false}, MessageIDs: []string{"a", "b"}, Type: waTypes.ReceiptTypeRead, Timestamp: time.UnixMilli(950)})
	if !e.threads[7].Unread {
		t.Fatal("someone else's read receipt is not ours")
	}
	e.onReceipt(&events.Receipt{MessageSource: waTypes.MessageSource{Chat: chat, IsFromMe: true}, MessageIDs: []string{"a"}, Type: waTypes.ReceiptTypeReadSelf, Timestamp: time.UnixMilli(800)})
	if !e.threads[7].Unread {
		t.Fatal("one of two read: still unread")
	}
	e.onReceipt(&events.Receipt{MessageSource: waTypes.MessageSource{Chat: chat, IsFromMe: true}, MessageIDs: []string{"b"}, Type: waTypes.ReceiptTypeRead, Timestamp: time.UnixMilli(950)})
	if e.threads[7].Unread || len(e.unreadWA[7]) != 0 {
		t.Fatal("all read elsewhere: read here")
	}
}

// The last word ours (sent from another device): the chat is read.
func TestLastIsMine(t *testing.T) {
	e := NewEngine(t.TempDir(), &quiet{})
	if e.lastIsMine(5) {
		t.Fatal("unknown self")
	}
	e.selfID = 5
	if !e.lastIsMine(5) || e.lastIsMine(6) || e.lastIsMine(0) {
		t.Fatal("lastIsMine")
	}
}

// Read all keeps a floor: a chat Meta sends only later, older than it, comes
// read, also after a restart; something newer is still unread. Only the
// inbox's chats can be unread at all.
func TestReadAllFloor(t *testing.T) {
	dir := t.TempDir()
	e := NewEngine(dir, nil)
	e.mu.Lock()
	e.readHere(1000, allRead)
	if e.unreadAfter(42, 100, 900) {
		t.Fatal("older than Read all: read")
	}
	if !e.unreadAfter(42, 100, 1100) {
		t.Fatal("newer than Read all: unread")
	}
	e.mu.Unlock()
	again := NewEngine(dir, nil)
	again.mu.Lock()
	defer again.mu.Unlock()
	if again.unreadAfter(43, 100, 900) {
		t.Fatal("Read all forgotten after a restart")
	}
	for folder, want := range map[string]bool{"": true, "inbox": true, "e2ee_cutover": false, "archived": false, "pending": false, "other": false, "legacy": false} {
		if inboxFolder(folder) != want {
			t.Fatalf("folder %q: %v", folder, !want)
		}
	}
}

// Read elsewhere, the screens are told how far, also when the chat here was
// never unread (a message the screens counted on their own): never past what
// a receipt names while some here are still unread.
func TestReadElsewhereTold(t *testing.T) {
	q := &quiet{}
	e := NewEngine(t.TempDir(), q)
	e.mu.Lock()
	e.threads[7] = &Thread{Key: 7, LastMs: 900}
	e.readUpTo(7, 900)
	e.mu.Unlock()
	if n := len(q.events); n == 0 || q.events[n-1] != `{"thread":7,"type":"read","upTo":900}` {
		t.Fatalf("Meta's read mark not told: %v", q.events)
	}
	e.mu.Lock()
	e.threads[8] = &Thread{Key: 8, LastMs: 900, Unread: true}
	e.unreadWA[8] = []string{"a", "b"}
	e.sent["a"] = &Message{ID: "a", Ms: 800}
	e.sent["b"] = &Message{ID: "b", Ms: 900}
	e.mu.Unlock()
	chat := waTypes.JID{User: "8", Server: waTypes.MessengerServer}
	e.onReceipt(&events.Receipt{MessageSource: waTypes.MessageSource{Chat: chat, IsFromMe: true}, MessageIDs: []string{"a"}, Type: waTypes.ReceiptTypeReadSelf, Timestamp: time.UnixMilli(950)})
	if n := len(q.events); q.events[n-1] != `{"thread":8,"type":"read","upTo":800}` {
		t.Fatalf("one of two read: only up to it: %v", q.events[n-1])
	}
	e.onReceipt(&events.Receipt{MessageSource: waTypes.MessageSource{Chat: chat, IsFromMe: true}, MessageIDs: []string{"b"}, Type: waTypes.ReceiptTypeRead, Timestamp: time.UnixMilli(960)})
	if n := len(q.events); q.events[n-1] != `{"thread":8,"type":"read","upTo":960}` {
		t.Fatalf("all read: up to the receipt: %v", q.events[n-1])
	}
}

type events110 struct{ got []string }

func (l *events110) OnEvent(s string) { l.got = append(l.got, s) }

// The others' receipts and watermarks (#110): only messages of ours count, a
// mark only rises, and both stay after a restart.
func TestSeenKept(t *testing.T) {
	dir := t.TempDir()
	l := &events110{}
	e := NewEngine(dir, l)
	e.mu.Lock()
	e.sent["mine"] = &Message{ID: "mine", Mine: true}
	e.sent["theirs"] = &Message{ID: "theirs"}
	e.othersSeen(7, 42, 300, 200)
	e.othersSeen(7, 42, 100, 0) // older: nothing moves
	e.mu.Unlock()
	chat := waTypes.NewJID("1", waTypes.MessengerServer)
	e.onReceipt(&events.Receipt{MessageSource: waTypes.MessageSource{Chat: chat}, MessageIDs: []string{"mine", "theirs", "unknown"}, Type: waTypes.ReceiptTypeRead})
	e.onReceipt(&events.Receipt{MessageSource: waTypes.MessageSource{Chat: chat}, MessageIDs: []string{"mine"}, Type: waTypes.ReceiptTypeDelivered})
	if e.markOf("mine") != "read" || e.markOf("theirs") != "" || e.markOf("unknown") != "" {
		t.Fatalf("marks: %v", e.seen.M)
	}
	if len(l.got) != 2 {
		t.Fatalf("one seen and one receipt event, got %v", l.got)
	}

	again := NewEngine(dir, l)
	if again.markOf("mine") != "read" {
		t.Fatal("mark lost after a restart")
	}
	if w, ok := again.watermarks(7); !ok || w != [2]int64{300, 200} {
		t.Fatalf("watermarks after a restart: %v", w)
	}
	l.got = nil
	again.emit(map[string]any{"type": "thread", "thread": &Thread{Key: 7}})
	again.emit(map[string]any{"type": "message", "message": &Message{ID: "mine", Mine: true}})
	if len(l.got) != 3 || !strings.Contains(l.got[1], `"type":"seen"`) || !strings.Contains(l.got[2], `"mark":"read"`) {
		t.Fatalf("kept marks shown again: %v", l.got)
	}
}
