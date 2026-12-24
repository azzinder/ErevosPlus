// SPDX-FileCopyrightText: 2026 azzinder
//
// SPDX-License-Identifier: AGPL-3.0-or-later

package core

import (
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"sync/atomic"
	"testing"

	"go.mau.fi/mautrix-meta/pkg/messagix/cookies"
	"go.mau.fi/mautrix-meta/pkg/messagix/httpclient"
)

// The engine's client goes through a proxy of the machine's environment too, where one is set: here
// it would stand between the client and the test's own server.
func init() {
	for _, name := range []string{"HTTPS_PROXY", "https_proxy", "HTTP_PROXY", "http_proxy", "ALL_PROXY", "all_proxy"} {
		os.Unsetenv(name)
	}
}

// everyHostDoor is a SOCKS5 door that leads every address to `to`: the engine's own requests to
// facebook.com reach a server of the test, and never leave the machine.
func everyHostDoor(t *testing.T, to string) string {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { ln.Close() })
	go func() {
		for {
			c, err := ln.Accept()
			if err != nil {
				return
			}
			go func() {
				defer c.Close()
				b := make([]byte, 512)
				io.ReadFull(c, b[:2])
				io.ReadFull(c, b[:b[1]])
				c.Write([]byte{5, 0})
				io.ReadFull(c, b[:4])
				if b[3] == 3 {
					io.ReadFull(c, b[:1])
					io.ReadFull(c, b[:int(b[0])+2])
				} else {
					io.ReadFull(c, b[:6])
				}
				up, err := net.Dial("tcp", to)
				if err != nil {
					return
				}
				defer up.Close()
				c.Write([]byte{5, 0, 0, 1, 0, 0, 0, 0, 0, 0})
				go io.Copy(up, c)
				io.Copy(c, up)
			}()
		}
	}()
	return "socks5://" + ln.Addr().String()
}

// Meta refuses the sign-in (#266): the app is told so and how, in one word, and what was kept of
// the sign-in stays whole, also when it is tried again.
func TestRefusedSignInSaysHowAndKeepsWhatItHad(t *testing.T) {
	httpclient.DisableTLSVerification = true
	defer func() { httpclient.DisableTLSVerification = false }()
	for why, answer := range map[string]http.HandlerFunc{
		"login-page": func(w http.ResponseWriter, r *http.Request) {
			http.Redirect(w, r, "/login.php?next=x", http.StatusFound)
		},
		"session-ended": func(w http.ResponseWriter, r *http.Request) {
			http.SetCookie(w, &http.Cookie{Name: "xs", Value: "deleted", MaxAge: -1})
			http.Redirect(w, r, "/", http.StatusFound)
		},
		"checkpoint": func(w http.ResponseWriter, r *http.Request) { http.Redirect(w, r, "/checkpoint/1/", http.StatusFound) },
	} {
		t.Run(why, func(t *testing.T) {
			var asked atomic.Int32
			srv := httptest.NewTLSServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { asked.Add(1); answer(w, r) }))
			defer srv.Close()
			said := &quiet{}
			e := NewEngine(t.TempDir(), said)
			if err := e.login(map[string]string{"c_user": "1", "xs": "x", "datr": "d"}); err != nil {
				t.Fatal(err)
			}
			if _, err := e.setProxy(everyHostDoor(t, srv.Listener.Addr().String()), false); err != nil {
				t.Fatal(err)
			}
			for try := 1; try <= 2; try++ {
				said.events = nil
				if _, err := e.start(); err == nil {
					t.Fatal("started with a refused sign-in")
				}
				if asked.Load() != int32(try) {
					t.Fatalf("asked %d times at try %d", asked.Load(), try)
				}
				var evt struct {
					Type, Why string
					SignIn    bool
				}
				if len(said.events) != 1 || json.Unmarshal([]byte(said.events[0]), &evt) != nil {
					t.Fatalf("events: %v", said.events)
				}
				if evt.Type != "fatal" || !evt.SignIn || evt.Why != why {
					t.Fatalf("said %+v, not %s", evt, why)
				}
				if ck, err := e.loadCookies(); err != nil || ck.Get("xs") != "x" || ck.Get("c_user") != "1" {
					t.Fatalf("the kept sign-in changed: %v", err)
				}
			}
		})
	}
}

// No network, or a server that does not answer, is no refusal, whatever words its address has.
func TestNoNetworkIsNoRefusal(t *testing.T) {
	for _, err := range []error{
		&url.Error{Op: "Get", URL: "https://www.facebook.com/login/device-based/?token=1", Err: errors.New("i/o timeout")},
		fmt.Errorf("failed to load inbox: %w", httpclient.ErrMaxRetriesReached),
		fmt.Errorf("failed to load inbox: %w", httpclient.ErrRateLimited),
		errors.New("invalid character '<' looking for beginning of value: unexpected token"),
	} {
		if why := refusal(err); why != "" {
			t.Errorf("%v: %s", err, why)
		}
	}
}

// A sign-in that Meta took the session out of is not written over the one kept.
func TestHalfASignInIsNotKept(t *testing.T) {
	e := NewEngine(t.TempDir(), &quiet{})
	if err := e.login(map[string]string{"c_user": "1", "xs": "x", "datr": "d"}); err != nil {
		t.Fatal(err)
	}
	ck, err := e.loadCookies()
	if err != nil {
		t.Fatal(err)
	}
	ck.UpdateFromResponse(&http.Response{Header: http.Header{"Set-Cookie": {"xs=deleted; Max-Age=0; Expires=Thu, 01 Jan 1970 00:00:01 GMT"}}})
	if ck.Get(cookies.FBCookieXS) != "" {
		t.Fatal("the session is still there: the check checks nothing")
	}
	if e.saveCookies(ck) == nil {
		t.Fatal("kept without its session")
	}
	if kept, err := e.loadCookies(); err != nil || kept.Get(cookies.FBCookieXS) != "x" {
		t.Fatalf("the kept sign-in was lost: %v", err)
	}
	ck.Set(cookies.FBCookieXS, "renewed")
	if err := e.saveCookies(ck); err != nil {
		t.Fatal(err)
	}
	if kept, _ := e.loadCookies(); kept.Get(cookies.FBCookieXS) != "renewed" {
		t.Fatal("the renewed sign-in was not kept")
	}
}
