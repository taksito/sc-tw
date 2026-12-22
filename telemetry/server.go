package main

import (
	"encoding/json"
	"fmt"
	"io/fs"
	"net/http"
	"os"
	"path/filepath"
	"sync"
	"time"
)

// hub 把最新的 frame 分送給所有開著的面板；跟不上的面板直接跳到最新一筆。
type hub struct {
	mu     sync.Mutex
	status string
	subs   map[chan sse]struct{}
}

type sse struct {
	event string
	data  []byte
}

func newHub() *hub { return &hub{status: "waiting", subs: map[chan sse]struct{}{}} }

func (h *hub) send(m sse) {
	for c := range h.subs {
		select {
		case c <- m:
		default:
			select {
			case <-c:
			default:
			}
			select {
			case c <- m:
			default:
			}
		}
	}
}

func (h *hub) publish(data []byte) {
	h.mu.Lock()
	defer h.mu.Unlock()
	h.send(sse{"frame", data})
}

func (h *hub) setStatus(v string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	if h.status != v {
		h.status = v
		h.send(sse{"status", []byte(v)})
	}
}

func (h *hub) subscribe() (chan sse, string) {
	h.mu.Lock()
	defer h.mu.Unlock()
	c := make(chan sse, 4)
	h.subs[c] = struct{}{}
	return c, h.status
}

func (h *hub) unsubscribe(c chan sse) {
	h.mu.Lock()
	defer h.mu.Unlock()
	delete(h.subs, c)
}

// config 只存遙測密碼，放在使用者自己的設定資料夾。
type config struct {
	mu     sync.Mutex
	path   string
	pass   string
	notify chan struct{}
}

func loadConfig(path string) *config {
	c := &config{path: path, notify: make(chan struct{})}
	if data, err := os.ReadFile(path); err == nil {
		var v struct {
			Passphrase string `json:"passphrase"`
		}
		if json.Unmarshal(data, &v) == nil {
			c.pass = v.Passphrase
		}
	}
	return c
}

func (c *config) passphrase() string {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.pass
}

func (c *config) changed() <-chan struct{} {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.notify
}

func (c *config) setPassphrase(p string) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	c.pass = p
	close(c.notify)
	c.notify = make(chan struct{})
	data, err := json.Marshal(map[string]string{"passphrase": p})
	if err != nil {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(c.path), 0o700); err != nil {
		return err
	}
	return os.WriteFile(c.path, data, 0o600)
}

func validPassphrase(p string) bool {
	if len(p) > 128 {
		return false
	}
	for _, r := range p {
		if r < 0x20 || r > 0x7e {
			return false
		}
	}
	return true
}

func handler(h *hub, cfg *config, ui fs.FS, host string) http.Handler {
	mux := http.NewServeMux()
	mux.Handle("GET /", http.FileServerFS(ui))
	mux.HandleFunc("GET /api/stream", func(w http.ResponseWriter, r *http.Request) {
		w.Header().Set("Content-Type", "text/event-stream")
		w.Header().Set("Cache-Control", "no-store")
		rc := http.NewResponseController(w)
		c, state := h.subscribe()
		defer h.unsubscribe(c)
		fmt.Fprintf(w, "event: status\ndata: %s\n\n", state)
		if rc.Flush() != nil {
			return
		}
		ping := time.NewTicker(15 * time.Second)
		defer ping.Stop()
		for {
			select {
			case <-r.Context().Done():
				return
			case <-ping.C:
				fmt.Fprint(w, ": ping\n\n")
			case m := <-c:
				fmt.Fprintf(w, "event: %s\ndata: %s\n\n", m.event, m.data)
			}
			if rc.Flush() != nil {
				return
			}
		}
	})
	mux.HandleFunc("POST /api/passphrase", func(w http.ResponseWriter, r *http.Request) {
		var v struct {
			Passphrase string `json:"passphrase"`
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&v) != nil || !validPassphrase(v.Passphrase) {
			http.Error(w, "密碼格式不正確", http.StatusBadRequest)
			return
		}
		if err := cfg.setPassphrase(v.Passphrase); err != nil {
			http.Error(w, "密碼已套用，但無法存檔", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	// 只接受本機面板自己的請求，避免其他網頁讀到遙測或改密碼。
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		origin := r.Header.Get("Origin")
		if r.Host != host || (origin != "" && origin != "http://"+host) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		mux.ServeHTTP(w, r)
	})
}
