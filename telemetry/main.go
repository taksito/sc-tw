// SC 寬螢幕遙測面板：讀取《星際公民》內建的遙測串流（唯讀），在本機瀏覽器視窗顯示。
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
	"os/exec"
	"path/filepath"
	"runtime"
)

//go:embed ui
var embedded embed.FS

func main() {
	game := flag.String("game", "127.0.0.1:2942", "遊戲遙測位址")
	port := flag.Int("port", 29420, "面板使用的本機連接埠")
	noOpen := flag.Bool("no-open", false, "不要自動開啟面板視窗")
	flag.Parse()

	host := fmt.Sprintf("127.0.0.1:%d", *port)
	url := "http://" + host + "/"
	ln, err := net.Listen("tcp", host)
	if err != nil {
		fmt.Printf("無法使用 %s，面板可能已經在執行，或連接埠被佔用。\n可以改用：sc-telemetry-wide.exe -port 29421\n", host)
		if !*noOpen {
			fmt.Println("按 Enter 關閉。")
			fmt.Scanln()
		}
		os.Exit(1)
	}
	dir, err := os.UserConfigDir()
	if err != nil {
		dir = "."
	}
	cfg := loadConfig(filepath.Join(dir, "sc-telemetry-wide", "config.json"))
	h := newHub()
	go follow(context.Background(), *game, h, cfg)

	ui, err := fs.Sub(embedded, "ui")
	if err != nil {
		panic(err)
	}
	fmt.Println("SC 寬螢幕遙測面板已啟動：" + url)
	fmt.Println("關閉這個視窗就會停止。")
	if !*noOpen {
		open(url)
	}
	if err = http.Serve(ln, handler(h, cfg, ui, host)); err != nil {
		fmt.Println(err)
		os.Exit(1)
	}
}

// open 優先用 Edge／Chrome 的 App 模式開啟（沒有網址列），找不到才用預設瀏覽器。
func open(url string) {
	if runtime.GOOS != "windows" {
		return
	}
	for _, base := range []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LocalAppData")} {
		for _, exe := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
			path := filepath.Join(base, exe)
			if _, err := os.Stat(path); base != "" && err == nil && exec.Command(path, "--app="+url).Start() == nil {
				return
			}
		}
	}
	_ = exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
}
