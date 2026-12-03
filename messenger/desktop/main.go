// SPDX-FileCopyrightText: 2026 azzinder
//
// SPDX-License-Identifier: AGPL-3.0-or-later

// Package main is Messenger's engine (core/) for Erevos+ on a computer: a C library that the
// desktop shell (desktop/engines.js) loads and calls, as the phone's app calls the same engine
// through gomobile. The same ops, the same events.
//
//	void  erevos_messenger_init(const char *dir);
//	char *erevos_messenger_call(const char *op, const char *args);  // blocks until it answers
//	char *erevos_messenger_next_event(uint32_t wait_ms);           // NULL when none came meanwhile
//	void  erevos_messenger_free(char *text);
//
// Built with: go build -buildmode=c-shared -o libmessenger.so ./desktop
package main

/*
#include <stdint.h>
#include <stdlib.h>
*/
import "C"

import (
	"strings"
	"sync"
	"sync/atomic"
	"time"
	"unsafe"

	"github.com/azzinder/erevos-messenger/core"
)

// keep is the most events that wait for the shell: one that stopped asking (a reload) does not
// let them grow without end.
const keep = 20000

type queue struct {
	mu     sync.Mutex
	events []string
	came   chan struct{}
}

func (q *queue) OnEvent(event string) {
	q.mu.Lock()
	if len(q.events) >= keep {
		q.events = q.events[1:]
	}
	q.events = append(q.events, event)
	q.mu.Unlock()
	select {
	case q.came <- struct{}{}:
	default:
	}
}

// next is the oldest event, waiting up to wait for one; "" and false when none came.
func (q *queue) next(wait time.Duration) (string, bool) {
	deadline := time.Now().Add(wait)
	for {
		q.mu.Lock()
		if len(q.events) > 0 {
			event := q.events[0]
			q.events = q.events[1:]
			q.mu.Unlock()
			return event, true
		}
		q.mu.Unlock()
		left := time.Until(deadline)
		if left <= 0 {
			return "", false
		}
		select {
		case <-q.came:
		case <-time.After(left):
		}
	}
}

var (
	once   sync.Once
	engine atomic.Pointer[core.Engine]
	events = &queue{came: make(chan struct{}, 1)}
)

func out(s string) *C.char {
	return C.CString(strings.ReplaceAll(s, "\x00", ""))
}

//export erevos_messenger_init
func erevos_messenger_init(dir *C.char) {
	d := C.GoString(dir)
	once.Do(func() { engine.Store(core.NewEngine(d, events)) })
}

//export erevos_messenger_call
func erevos_messenger_call(op *C.char, args *C.char) *C.char {
	e := engine.Load()
	if e == nil {
		return out(`{"error":"messenger engine not started"}`)
	}
	return out(e.Call(C.GoString(op), C.GoString(args)))
}

//export erevos_messenger_next_event
func erevos_messenger_next_event(waitMs C.uint32_t) *C.char {
	event, ok := events.next(time.Duration(waitMs) * time.Millisecond)
	if !ok {
		return nil
	}
	return out(event)
}

//export erevos_messenger_free
func erevos_messenger_free(text *C.char) {
	if text != nil {
		C.free(unsafe.Pointer(text))
	}
}

func main() {}
