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

// config 放在使用者自己的設定資料夾。
type config struct {
	mu     sync.Mutex
	path   string
	v      settings
	notify chan struct{}
}

type settings struct {
	Passphrase string `json:"passphrase"`
	Left       int    `json:"left,omitempty"` // 舊版只記寬度（螢幕寬度的千分比），還沒移動過視窗時沿用
	Right      int    `json:"right,omitempty"`
	Hotkey     string `json:"hotkey,omitempty"` // 叫出游標的快速鍵，例如 Ctrl+Alt+Q
	Folder     string `json:"folder,omitempty"` // StarCitizen 資料夾，空白就自動尋找

	Windows map[string]window `json:"windows,omitempty"` // left、right、full 各自的位置與釘選
}

// window 是一個面板視窗的位置（螢幕像素）。
type window struct {
	X        int  `json:"x"`
	Y        int  `json:"y"`
	W        int  `json:"w"`
	H        int  `json:"h"`
	Unpinned bool `json:"unpinned,omitempty"` // 預設釘選在最上層
}

func (s settings) legacyWidth(side string) int {
	v := s.Left
	if side == "right" {
		v = s.Right
	}
	if v < 100 || v > 450 {
		return defaultWidth
	}
	return v
}

func loadConfig(path string) *config {
	c := &config{path: path, notify: make(chan struct{})}
	if data, err := os.ReadFile(path); err == nil && json.Unmarshal(data, &c.v) != nil {
		c.v = settings{}
	}
	return c
}

func (c *config) get() settings {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.v
}

func (c *config) passphrase() string { return c.get().Passphrase }

func (c *config) changed() <-chan struct{} {
	c.mu.Lock()
	defer c.mu.Unlock()
	return c.notify
}

func (c *config) update(f func(*settings)) error {
	c.mu.Lock()
	defer c.mu.Unlock()
	f(&c.v)
	data, err := json.MarshalIndent(c.v, "", "  ")
	if err != nil {
		return err
	}
	if err = os.MkdirAll(filepath.Dir(c.path), 0o700); err != nil {
		return err
	}
	return os.WriteFile(c.path, data, 0o600)
}

func (c *config) window(side string) window {
	c.mu.Lock()
	defer c.mu.Unlock()
	v, ok := c.v.Windows[side]
	if !ok && side == "full" {
		v.Unpinned = true // 單一視窗預設是一般視窗
	}
	return v
}

func (c *config) setWindow(side string, f func(*window)) error {
	w := c.window(side)
	return c.update(func(s *settings) {
		f(&w)
		if s.Windows == nil {
			s.Windows = map[string]window{}
		}
		s.Windows[side] = w
	})
}

func (c *config) setPassphrase(p string) error {
	err := c.update(func(v *settings) { v.Passphrase = p })
	c.mu.Lock()
	defer c.mu.Unlock()
	close(c.notify)
	c.notify = make(chan struct{})
	return err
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

// shell 是桌面視窗；沒有自己的視窗時（例如用瀏覽器開啟）是 nil。
type shell interface {
	drag(side, edge string)   // 跟著游標移動（edge 空白）或縮放，放開左鍵才結束
	dock(side string)         // 貼回螢幕側邊
	pin(side string, on bool) // 釘選在最上層
	pinned(side string) bool
	focusGame() bool // 把鍵盤滑鼠還給遊戲
	quit()
}

func reply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("Cache-Control", "no-store")
	_ = json.NewEncoder(w).Encode(v)
}

func handler(h *hub, cfg *config, l *link, gear *gearLog, sh shell, ui fs.FS, host string) http.Handler {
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
	mux.HandleFunc("GET /api/gear", func(w http.ResponseWriter, r *http.Request) {
		reply(w, gear.get(r.URL.Query().Get("player")))
	})
	mux.HandleFunc("POST /api/folder", func(w http.ResponseWriter, r *http.Request) {
		var v struct {
			Folder string `json:"folder"`
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 4096)).Decode(&v) != nil {
			http.Error(w, "格式不正確", http.StatusBadRequest)
			return
		}
		if v.Folder != "" && findLog(v.Folder) == "" {
			http.Error(w, "這個資料夾裡找不到 Game.log", http.StatusBadRequest)
			return
		}
		if err := cfg.update(func(s *settings) { s.Folder = v.Folder }); err != nil {
			http.Error(w, "無法存檔", http.StatusInternalServerError)
			return
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("GET /api/info", func(w http.ResponseWriter, r *http.Request) {
		side := r.URL.Query().Get("side")
		reply(w, map[string]any{"pinned": sh != nil && sh.pinned(side), "shell": sh != nil, "hotkey": cfg.hotkey(), "folder": cfg.get().Folder})
	})
	mux.HandleFunc("GET /api/actions", func(w http.ResponseWriter, r *http.Request) {
		list, err := l.list(r.Context())
		if err != nil {
			reply(w, map[string]any{"error": reason(err)})
			return
		}
		reply(w, map[string]any{"actions": list})
	})
	mux.HandleFunc("POST /api/trigger", func(w http.ResponseWriter, r *http.Request) {
		var v struct {
			Action string `json:"action"`
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&v) != nil || v.Action == "" {
			http.Error(w, "缺少操作名稱", http.StatusBadRequest)
			return
		}
		// 先把焦點還給遊戲再送出，遊戲在背景時可能不處理操作。
		if sh != nil && sh.focusGame() {
			time.Sleep(120 * time.Millisecond)
		}
		result, err := l.trigger(r.Context(), v.Action)
		if err != nil {
			result = reason(err)
		}
		reply(w, map[string]string{"status": result})
	})
	mux.HandleFunc("POST /api/window", func(w http.ResponseWriter, r *http.Request) {
		var v struct {
			Side   string `json:"side"`
			Action string `json:"action"` // drag、dock、pin、unpin
			Edge   string `json:"edge"`
		}
		if json.NewDecoder(http.MaxBytesReader(w, r.Body, 1024)).Decode(&v) != nil || (v.Side != "left" && v.Side != "right" && v.Side != "full") || !validEdge(v.Edge) {
			http.Error(w, "格式不正確", http.StatusBadRequest)
			return
		}
		if sh != nil {
			switch v.Action {
			case "drag":
				sh.drag(v.Side, v.Edge)
			case "dock":
				sh.dock(v.Side)
			case "pin", "unpin":
				sh.pin(v.Side, v.Action == "pin")
			default:
				http.Error(w, "格式不正確", http.StatusBadRequest)
				return
			}
		}
		w.WriteHeader(http.StatusNoContent)
	})
	mux.HandleFunc("POST /api/focus-game", func(w http.ResponseWriter, _ *http.Request) {
		reply(w, map[string]bool{"ok": sh != nil && sh.focusGame()})
	})
	mux.HandleFunc("POST /api/quit", func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(http.StatusNoContent)
		if sh != nil {
			go sh.quit()
		}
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

const defaultHotkey = "Ctrl+Alt+Q"

func (c *config) hotkey() string {
	if v := c.get().Hotkey; v != "" {
		return v
	}
	return defaultHotkey
}
