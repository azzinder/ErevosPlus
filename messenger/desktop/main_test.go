// SPDX-FileCopyrightText: 2026 azzinder
//
// SPDX-License-Identifier: AGPL-3.0-or-later

package main

import (
	"bytes"
	"context"
	"crypto/rand"
	"os"
	"path/filepath"
	"testing"

	"go.mau.fi/whatsmeow/store/sqlstore"
	waLog "go.mau.fi/whatsmeow/util/log"
)

func TestTheKeyStoreIsEncryptedOnTheComputer(t *testing.T) {
	path := filepath.Join(t.TempDir(), "e2ee.db")
	key := make([]byte, 32)
	rand.Read(key)
	c, err := sqlstore.New(context.Background(), "sqlite3", e2eeAt(path, key), waLog.Noop)
	if err != nil {
		t.Fatal(err)
	}
	dev := c.NewDevice()
	if dev == nil {
		t.Fatal("no device")
	}
	c.Close()
	b, err := os.ReadFile(path)
	if err != nil || len(b) == 0 {
		t.Fatal("no store written", err)
	}
	if bytes.Contains(b, []byte("SQLite format")) || bytes.Contains(b, []byte("whatsmeow")) {
		t.Fatal("the store lies as it is")
	}
	// It opens again with its key, and not with another.
	again, err := sqlstore.New(context.Background(), "sqlite3", e2eeAt(path, key), waLog.Noop)
	if err != nil {
		t.Fatal(err)
	}
	again.Close()
	other := make([]byte, 32)
	if c, err := sqlstore.New(context.Background(), "sqlite3", e2eeAt(path, other), waLog.Noop); err == nil {
		c.Close()
		t.Fatal("opened with another key")
	}
}
