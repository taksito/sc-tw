// SC 寬螢幕遙測面板：讀取《星際公民》官方遙測，並在玩家按下按鈕時送出官方允許的操作。
package main

import (
	"context"
	"embed"
	"flag"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"runtime"
	"time"
)

//go:embed ui
var embedded embed.FS

// Windows 的視窗和訊息迴圈必須固定在同一條執行緒。
func init() { runtime.LockOSThread() }

func main() {
	game := flag.String("game", "127.0.0.1:2942", "遊戲遙測位址")
	port := flag.Int("port", 29420, "面板使用的本機連接埠")
	full := flag.Bool("full", false, "用單一視窗顯示全部面板，不拆成左右兩邊")
	noOpen := flag.Bool("no-open", false, "只啟動本機服務，不開視窗")
	flag.Parse()

	host := fmt.Sprintf("127.0.0.1:%d", *port)
	url := "http://" + host + "/"
	ln, err := net.Listen("tcp", host)
	if err != nil {
		fail(fmt.Sprintf("無法使用 %s，面板可能已經在執行。", host))
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = "."
	}
	dir = filepath.Join(dir, "sc-telemetry-wide")
	cfg, h, l := loadConfig(filepath.Join(dir, "config.json")), newHub(), &link{}
	go follow(context.Background(), *game, h, cfg, l)

	gear := &gearLog{}
	go gear.follow(context.Background(), func() string { return cfg.get().Folder }, 2*time.Second)

	ui, err := fs.Sub(embedded, "ui")
	if err != nil {
		panic(err)
	}
	var sh shell
	run := func() { select {} }
	if !*noOpen {
		sh, run = openWindows(url, dir, *full, cfg)
	}
	go func() {
		if err := http.Serve(ln, handler(h, cfg, l, gear, sh, ui, host)); err != nil {
			fail(err.Error())
		}
	}()
	run()
}
