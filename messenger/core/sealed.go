// SPDX-FileCopyrightText: 2026 azzinder
//
// SPDX-License-Identifier: AGPL-3.0-or-later

package core

// Files the engine keeps, encrypted on a computer (Erevos+'s desktop shell gives the key, see
// desktop/main.go): the sign-in (cookies.json, account.json, platform), what was read
// (read.json), the pictures and files of chats (media/), and what fetch writes. On the phone
// no key is set and they are written as they are, in the app's private folder.
//
// The format (the same in the Signal engine, signal/src/sealed.rs, and the shell,
// desktop/sealed.js): "EVF1", an 8-byte random nonce prefix, then the content in chunks of
// 64 KiB, each sealed with ChaCha20-Poly1305 (IETF); a chunk's nonce is the prefix and its
// number (big-endian, 4 bytes), its associated data 1 for the last chunk and 0 before. The last
// chunk is shorter than 64 KiB, maybe empty, so a file cut short or made longer never opens.

import (
	"bytes"
	"crypto/rand"
	"crypto/sha256"
	"encoding/binary"
	"errors"
	"io"
	"os"
	"sync/atomic"

	"golang.org/x/crypto/chacha20poly1305"
)

const (
	sealedMagic = "EVF1"
	sealedChunk = 64 * 1024
	sealedHead  = 4 + 8
)

var storeKey atomic.Pointer[[32]byte]

// SetStoreKey makes the engine keep its files encrypted with key (32 bytes), from then on; set
// once, before the engine starts.
func SetStoreKey(key []byte) error {
	if len(key) != 32 {
		return errors.New("the store key is 32 bytes")
	}
	var k [32]byte
	copy(k[:], key)
	storeKey.Store(&k)
	return nil
}

// mediaPlain: the pictures and files of chats stay as they are although a store key is set (the
// phone, whose screens read them as files).
var mediaPlain atomic.Bool

// SetStateKey is SetStoreKey for the phone: what the engine keeps of the account (the sign-in's
// cookies, the account, what was read and seen) is encrypted with key from then on, and what was
// kept before one was set is encrypted as it is next read (readKept). The pictures and files of
// chats, which the phone's screens open as files, and the key store of the encrypted chats stay
// as they are. Until the 12-21 AI-assisted security review the phone set no key at all, so the
// cookies that sign in to the Facebook account lay in the app's folder as they are.
func SetStateKey(key []byte) error {
	if err := SetStoreKey(key); err != nil {
		return err
	}
	mediaPlain.Store(true)
	return nil
}

// StoreSubkey is a key of its own for `use`, made from the store key; nil without one.
func StoreSubkey(use string) []byte {
	k := storeKey.Load()
	if k == nil {
		return nil
	}
	h := sha256.New()
	h.Write([]byte("erevos-store:" + use + ":"))
	h.Write(k[:])
	return h.Sum(nil)
}

// sealedWriter writes the format above to w.
type sealedWriter struct {
	w    io.Writer
	aead interface {
		Seal(dst, nonce, plaintext, ad []byte) []byte
	}
	prefix [8]byte
	n      uint32
	buf    []byte
	closed bool
}

func newSealedWriter(w io.Writer, key *[32]byte) (*sealedWriter, error) {
	aead, err := chacha20poly1305.New(key[:])
	if err != nil {
		return nil, err
	}
	s := &sealedWriter{w: w, aead: aead, buf: make([]byte, 0, sealedChunk)}
	if _, err := rand.Read(s.prefix[:]); err != nil {
		return nil, err
	}
	if _, err := w.Write(append([]byte(sealedMagic), s.prefix[:]...)); err != nil {
		return nil, err
	}
	return s, nil
}

func (s *sealedWriter) nonce() []byte {
	nonce := make([]byte, 12)
	copy(nonce, s.prefix[:])
	binary.BigEndian.PutUint32(nonce[8:], s.n)
	return nonce
}

func (s *sealedWriter) flush(last bool) error {
	ad := []byte{0}
	if last {
		ad[0] = 1
	}
	out := s.aead.Seal(nil, s.nonce(), s.buf, ad)
	s.n++
	s.buf = s.buf[:0]
	_, err := s.w.Write(out)
	return err
}

func (s *sealedWriter) Write(p []byte) (int, error) {
	written := 0
	for len(p) > 0 {
		// A full chunk goes only once more follows, so the last one is always shorter.
		if len(s.buf) == sealedChunk {
			if err := s.flush(false); err != nil {
				return written, err
			}
		}
		take := min(sealedChunk-len(s.buf), len(p))
		s.buf = append(s.buf, p[:take]...)
		p = p[take:]
		written += take
	}
	return written, nil
}

func (s *sealedWriter) Close() error {
	if s.closed {
		return nil
	}
	s.closed = true
	if len(s.buf) == sealedChunk {
		if err := s.flush(false); err != nil {
			return err
		}
	}
	return s.flush(true)
}

// openSealed opens a whole file of the format above.
func openSealed(b []byte, key *[32]byte) ([]byte, error) {
	if len(b) < sealedHead+16 || string(b[:4]) != sealedMagic {
		return nil, errors.New("not a sealed file")
	}
	aead, err := chacha20poly1305.New(key[:])
	if err != nil {
		return nil, err
	}
	nonce := make([]byte, 12)
	copy(nonce, b[4:12])
	rest := b[sealedHead:]
	var out bytes.Buffer
	for n := uint32(0); ; n++ {
		size := min(len(rest), sealedChunk+16)
		last := len(rest) < sealedChunk+16
		ad := []byte{0}
		if last {
			ad[0] = 1
		}
		binary.BigEndian.PutUint32(nonce[8:], n)
		plain, err := aead.Open(nil, nonce, rest[:size], ad)
		if err != nil {
			return nil, errors.New("the sealed file does not open")
		}
		out.Write(plain)
		rest = rest[size:]
		if last {
			return out.Bytes(), nil
		}
	}
}

// writeKept writes a file the engine keeps, encrypted when a store key is set; whole, beside and
// then put in place.
func writeKept(path string, data []byte) error {
	return writeWith(path, data, keptWriter)
}

// writeMedia is writeKept for a picture or a file of a chat (mediaWriter).
func writeMedia(path string, data []byte) error {
	return writeWith(path, data, mediaWriter)
}

func writeWith(path string, data []byte, writer func(io.Writer) (io.Writer, func() error, error)) error {
	tmp := path + ".new"
	f, err := os.OpenFile(tmp, os.O_CREATE|os.O_WRONLY|os.O_TRUNC, 0o600)
	if err != nil {
		return err
	}
	w, closer, err := writer(f)
	if err == nil {
		_, err = w.Write(data)
	}
	if err == nil {
		err = closer()
	}
	if cerr := f.Close(); err == nil {
		err = cerr
	}
	if err != nil {
		os.Remove(tmp)
		return err
	}
	return os.Rename(tmp, path)
}

// keptWriter is where a file the engine keeps is written: through the seal when a store key is set.
func keptWriter(f io.Writer) (io.Writer, func() error, error) {
	return sealingWriter(f, storeKey.Load())
}

// mediaWriter is keptWriter for a picture or a file of a chat: as it is where the store key
// covers only the account's state (SetStateKey).
func mediaWriter(f io.Writer) (io.Writer, func() error, error) {
	if mediaPlain.Load() {
		return sealingWriter(f, nil)
	}
	return keptWriter(f)
}

func sealingWriter(f io.Writer, k *[32]byte) (io.Writer, func() error, error) {
	if k == nil {
		return f, func() error { return nil }, nil
	}
	s, err := newSealedWriter(f, k)
	if err != nil {
		return nil, nil, err
	}
	return s, s.Close, nil
}

// readKept reads a file the engine keeps: opened when a store key is set (a file from before one
// was, unsealed, is read as it is only where none is set).
func readKept(path string) ([]byte, error) {
	b, err := os.ReadFile(path)
	if err != nil {
		return nil, err
	}
	k := storeKey.Load()
	if k == nil {
		return b, nil
	}
	// From before the phone had a key (SetStateKey): read as it is, and encrypted now. Only there:
	// a computer always had its key, so a file that is not sealed is not one of its own.
	if mediaPlain.Load() && (len(b) < 4 || string(b[:4]) != sealedMagic) {
		_ = writeKept(path, b)
		return b, nil
	}
	return openSealed(b, k)
}

// E2EEStore is the SQL driver and address of the encrypted chats' key store at path: SQLite as it
// is on the phone (in the app's private folder); on a computer the desktop library sets one that
// keeps it encrypted (desktop/main.go).
var E2EEStore = func(path string) (driver, dsn string) {
	return "sqlite", "file:" + path + "?_pragma=foreign_keys(1)&_pragma=busy_timeout(5000)"
}
