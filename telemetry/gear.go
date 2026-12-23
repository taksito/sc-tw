package main

import (
	"bufio"
	"context"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"sync"
	"time"
)

// 官方遙測沒有人物裝備，所以從遊戲自己寫的純文字記錄 Game.log 讀取。只讀，不修改。
// 每件裝備接到角色身上時會有一行，例如：
// <AttachmentReceived> Player[名字] Attachment[實例, 類別, 編號] Status[...] Port[wep_stocked_2] ...
var (
	attachLine = regexp.MustCompile(`<AttachmentReceived>.*?Player\[([^\]]*)\].*?Attachment\[([^\]]*)\].*?Port\[([^\]]*)\]`)
	loginLine  = regexp.MustCompile(`User Login Success - Handle\[([^\]]+)\]`)
)

type gearLog struct {
	mu      sync.Mutex
	path    string // 正在讀的檔案；空字串代表找不到
	owner   string
	players map[string]map[string]string // 玩家 → 掛點 → 類別
}

func (g *gearLog) reset(path string) {
	g.mu.Lock()
	defer g.mu.Unlock()
	g.path, g.owner, g.players = path, "", map[string]map[string]string{}
}

func (g *gearLog) line(text string) {
	if !strings.Contains(text, "<AttachmentReceived>") {
		if m := loginLine.FindStringSubmatch(text); m != nil {
			g.mu.Lock()
			g.owner = m[1]
			g.mu.Unlock()
		}
		return
	}
	m := attachLine.FindStringSubmatch(text)
	if m == nil {
		return
	}
	parts := strings.Split(m[2], ",")
	class := strings.TrimSpace(parts[0])
	if len(parts) > 1 {
		class = strings.TrimSpace(parts[1])
	}
	g.mu.Lock()
	defer g.mu.Unlock()
	if g.players[m[1]] == nil {
		if len(g.players) > 500 { // 長時間遊玩會遇到很多玩家，只留自己需要的量
			return
		}
		g.players[m[1]] = map[string]string{}
	}
	g.players[m[1]][m[3]] = class
}

// get 只回傳玩家自己的裝備，不會給出別人的名字或裝備。
func (g *gearLog) get(player string) map[string]any {
	g.mu.Lock()
	defer g.mu.Unlock()
	if player == "" {
		player = g.owner
	}
	items := map[string]string{}
	for port, class := range g.players[player] {
		items[port] = class
	}
	return map[string]any{"found": g.path != "", "known": player != "", "items": items}
}

var channels = []string{"LIVE", "PTU", "EPTU", "HOTFIX", "TECH-PREVIEW"}

// findLog 找最近寫入的 Game.log；folder 是玩家自己設定的 StarCitizen 資料夾。
func findLog(folder string) string {
	var dirs []string
	if folder != "" {
		dirs = append(dirs, folder, filepath.Dir(folder))
	} else {
		for d := 'C'; d <= 'Z'; d++ {
			for _, base := range []string{`Program Files\Roberts Space Industries`, `Roberts Space Industries`, `Games\Roberts Space Industries`, `RSI`} {
				dirs = append(dirs, string(d)+`:\`+base+`\StarCitizen`)
			}
		}
	}
	best, newest := "", time.Time{}
	try := func(p string) {
		if st, err := os.Stat(p); err == nil && !st.IsDir() && st.ModTime().After(newest) {
			best, newest = p, st.ModTime()
		}
	}
	for _, d := range dirs {
		try(filepath.Join(d, "Game.log"))
		for _, c := range channels {
			try(filepath.Join(d, c, "Game.log"))
		}
	}
	return best
}

// follow 持續讀新增的內容。遊戲重開會建立新檔，這時從頭讀起。
func (g *gearLog) follow(ctx context.Context, folder func() string, every time.Duration) {
	var pos int64
	var last string
	var looked time.Time
	g.reset("")
	for {
		if last == "" || time.Since(looked) > 15*every {
			looked = time.Now()
			if p := findLog(folder()); p != last {
				last, pos = p, 0
				g.reset(p)
			}
		}
		if last != "" {
			if st, err := os.Stat(last); err != nil {
				last = ""
				g.reset("")
			} else {
				if st.Size() < pos {
					pos = 0
					g.reset(last)
				}
				if st.Size() > pos {
					pos = g.read(last, pos)
				}
			}
		}
		select {
		case <-ctx.Done():
			return
		case <-time.After(every):
		}
	}
}

func (g *gearLog) read(path string, pos int64) int64 {
	f, err := os.Open(path)
	if err != nil {
		return pos
	}
	defer f.Close()
	if _, err = f.Seek(pos, io.SeekStart); err != nil {
		return pos
	}
	r := bufio.NewReaderSize(f, 1<<16)
	for {
		text, err := r.ReadString('\n')
		if err != nil { // 還沒寫完的最後一行留到下次
			return pos
		}
		pos += int64(len(text))
		g.line(text)
	}
}
