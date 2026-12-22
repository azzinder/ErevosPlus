// SPDX-FileCopyrightText: 2026 azzinder
//
// SPDX-License-Identifier: AGPL-3.0-or-later

package core

import (
	"bytes"
	"crypto/rand"
	"encoding/hex"
	"os"
	"path/filepath"
	"testing"
)

func TestSealedFilesOpenWholeAndNeverCutOrLengthened(t *testing.T) {
	var key [32]byte
	rand.Read(key[:])
	for _, size := range []int{0, 1, sealedChunk - 1, sealedChunk, sealedChunk + 1, 3*sealedChunk + 7} {
		plain := make([]byte, size)
		rand.Read(plain)
		var b bytes.Buffer
		w, err := newSealedWriter(&b, &key)
		if err != nil {
			t.Fatal(err)
		}
		// Written in odd pieces, as io.Copy may.
		for rest := plain; len(rest) > 0; {
			n := min(len(rest), 10007)
			if _, err := w.Write(rest[:n]); err != nil {
				t.Fatal(err)
			}
			rest = rest[n:]
		}
		if err := w.Close(); err != nil {
			t.Fatal(err)
		}
		sealed := b.Bytes()
		if bytes.Contains(sealed, plain) && size > 16 {
			t.Fatalf("%d: the content is there as it is", size)
		}
		got, err := openSealed(sealed, &key)
		if err != nil || !bytes.Equal(got, plain) {
			t.Fatalf("%d: does not open whole: %v", size, err)
		}
		if _, err := openSealed(sealed[:len(sealed)-1], &key); err == nil {
			t.Fatalf("%d: opened cut short", size)
		}
		if size >= sealedChunk {
			if _, err := openSealed(sealed[:sealedHead+sealedChunk+16], &key); err == nil {
				t.Fatalf("%d: opened cut at a chunk", size)
			}
		}
		if _, err := openSealed(append(append([]byte{}, sealed...), make([]byte, 16)...), &key); err == nil {
			t.Fatalf("%d: opened made longer", size)
		}
		var other [32]byte
		if _, err := openSealed(sealed, &other); err == nil {
			t.Fatalf("%d: opened with another key", size)
		}
	}
}

func TestKeptFilesAreSealedOnlyWithAStoreKey(t *testing.T) {
	dir := t.TempDir()
	file := filepath.Join(dir, "cookies.json")
	if err := writeKept(file, []byte(`{"c_user":"1"}`)); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(file); string(b) != `{"c_user":"1"}` {
		t.Fatal("without a key it is written as it is (the phone)")
	}
	defer storeKey.Store(nil)
	key := make([]byte, 32)
	rand.Read(key)
	if err := SetStoreKey(key); err != nil {
		t.Fatal(err)
	}
	if err := writeKept(file, []byte(`{"c_user":"1"}`)); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(file); bytes.Contains(b, []byte("c_user")) || string(b[:4]) != sealedMagic {
		t.Fatal("with a key it is sealed")
	}
	if b, err := readKept(file); err != nil || string(b) != `{"c_user":"1"}` {
		t.Fatalf("read back: %q %v", b, err)
	}
	if _, err := os.Stat(file + ".new"); !os.IsNotExist(err) {
		t.Fatal("nothing left beside it")
	}
	if StoreSubkey("e2ee") == nil || bytes.Equal(StoreSubkey("e2ee"), key) {
		t.Fatal("a subkey of its own")
	}
}

func TestAFileTheShellSealedOpensHere(t *testing.T) {
	// Made by desktop/sealed.js with the key 7…7, from "a\nb" (signal/src/sealed.rs opens it too).
	sealed, _ := hex.DecodeString("4556463158db8e8175f97c75e3befe63f492c67cb48966da3a7771e43c78c8")
	var key [32]byte
	for i := range key {
		key[i] = 7
	}
	if b, err := openSealed(sealed, &key); err != nil || string(b) != "a\nb" {
		t.Fatalf("%q %v", b, err)
	}
}

// The phone: the account's state is sealed, what was kept before the key is sealed as it is read,
// and the pictures and files of chats stay as they are.
func TestStateKeySealsStateAndLeavesMedia(t *testing.T) {
	dir := t.TempDir()
	cookies := filepath.Join(dir, "cookies.json")
	if err := writeKept(cookies, []byte(`{"c_user":"1","xs":"secret"}`)); err != nil {
		t.Fatal(err)
	}
	defer storeKey.Store(nil)
	defer mediaPlain.Store(false)
	key := make([]byte, 32)
	rand.Read(key)
	if err := SetStateKey(key); err != nil {
		t.Fatal(err)
	}
	got, err := readKept(cookies)
	if err != nil || string(got) != `{"c_user":"1","xs":"secret"}` {
		t.Fatalf("what was kept before the key still reads: %v", err)
	}
	if b, _ := os.ReadFile(cookies); bytes.Contains(b, []byte("secret")) || string(b[:4]) != sealedMagic {
		t.Fatal("and is sealed from then on")
	}
	if got, err := readKept(cookies); err != nil || string(got) != `{"c_user":"1","xs":"secret"}` {
		t.Fatalf("sealed, it reads: %v", err)
	}
	photo := filepath.Join(dir, "photo.jpg")
	if err := writeMedia(photo, []byte("JFIF-picture")); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(photo); string(b) != "JFIF-picture" {
		t.Fatal("a picture stays a file the phone's screens open")
	}
	// A computer (SetStoreKey alone) seals media too, and reads nothing that is not sealed.
	mediaPlain.Store(false)
	if err := writeMedia(photo, []byte("JFIF-picture")); err != nil {
		t.Fatal(err)
	}
	if b, _ := os.ReadFile(photo); bytes.Contains(b, []byte("JFIF")) {
		t.Fatal("on a computer a picture is sealed")
	}
	plain := filepath.Join(dir, "plain.json")
	os.WriteFile(plain, []byte("{}"), 0o600)
	if _, err := readKept(plain); err == nil {
		t.Fatal("on a computer a file that is not sealed does not read")
	}
}
