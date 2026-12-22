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
