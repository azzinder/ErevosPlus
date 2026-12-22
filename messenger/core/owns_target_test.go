// SPDX-FileCopyrightText: 2026 azzinder
// SPDX-License-Identifier: AGPL-3.0-or-later
// Additional terms under AGPL-3.0 section 7 apply: see AUTHORS.md.

package core

import (
	"testing"

	waTypes "go.mau.fi/whatsmeow/types"
)

// An edit or a revoke changes only a message of the same account in the same chat.
func TestSameOwner(t *testing.T) {
	alice := waTypes.NewJID("111", waTypes.MessengerServer)
	bob := waTypes.NewJID("222", waTypes.MessengerServer)
	group := waTypes.NewJID("999", waTypes.GroupServer)
	ref := waRef{Chat: bob, Sender: alice}
	if !sameOwner(ref, bob, alice) {
		t.Fatal("the writer's own edit must pass")
	}
	// From another of the writer's devices.
	device := alice
	device.Device = 7
	if !sameOwner(ref, bob, device) {
		t.Fatal("the writer's other device must pass")
	}
	if sameOwner(ref, bob, bob) {
		t.Fatal("another account must not change it")
	}
	if sameOwner(ref, group, alice) {
		t.Fatal("not from another chat")
	}
}

// A target the engine has not seen since it started is not dropped: its event goes on
// unchecked, with the chat and the sender, for the app to judge by the message it keeps.
func TestChangeOf(t *testing.T) {
	if changeOf(map[string]any{"type": "deleted"}, true, false, 5, 222) != nil {
		t.Fatal("known and not the writer's: nothing goes")
	}
	own := changeOf(map[string]any{"type": "deleted"}, true, true, 5, 111)
	if own == nil || own["unchecked"] != nil {
		t.Fatal("known and the writer's: goes as it is")
	}
	unknown := changeOf(map[string]any{"type": "edited", "id": "m1"}, false, false, 5, 111)
	if unknown == nil || unknown["unchecked"] != true || unknown["thread"] != int64(5) || unknown["by"] != int64(111) {
		t.Fatal("unknown: goes unchecked, with its chat and sender")
	}
}

func TestOwnsTargetUnknown(t *testing.T) {
	alice := waTypes.NewJID("111", waTypes.MessengerServer)
	bob := waTypes.NewJID("222", waTypes.MessengerServer)
	e := &Engine{waRefs: map[string]waRef{"m1": {Chat: bob, Sender: alice}}}
	if known, owns := e.ownsTarget("m1", bob, alice); !known || !owns {
		t.Fatal("the writer's own")
	}
	if known, owns := e.ownsTarget("m1", bob, bob); !known || owns {
		t.Fatal("known, another account")
	}
	// As after a restart: the message came before it.
	if known, owns := e.ownsTarget("m0", bob, alice); known || owns {
		t.Fatal("unknown is said so, not refused")
	}
}
