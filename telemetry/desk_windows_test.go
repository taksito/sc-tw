package main

import (
	"os"
	"path/filepath"
	"runtime"
	"testing"
	"time"
	"unsafe"

	"golang.org/x/sys/windows"
)

// 兩個真的視窗：驗證位置、寬度限制、存檔，以及把焦點交給指定程序的視窗。
func TestDesktop(t *testing.T) {
	runtime.LockOSThread()
	create, peek, winRect := user32.NewProc("CreateWindowExW"), user32.NewProc("PeekMessageW"), user32.NewProc("GetWindowRect")
	dispatch := user32.NewProc("DispatchMessageW")
	pump := func(d time.Duration) {
		var msg [64]byte
		for end := time.Now().Add(d); time.Now().Before(end); time.Sleep(5 * time.Millisecond) {
			for {
				r, _, _ := peek.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0, 1)
				if r == 0 {
					break
				}
				dispatch.Call(uintptr(unsafe.Pointer(&msg)))
			}
		}
	}
	open := func(title string) windows.HWND {
		h, _, err := create.Call(0, uintptr(unsafe.Pointer(windows.StringToUTF16Ptr("Static"))), uintptr(unsafe.Pointer(windows.StringToUTF16Ptr(title))), 0x10CF0000, 0, 0, 300, 300, 0, 0, 0, 0)
		if h == 0 {
			t.Skip("沒有桌面可以開視窗：", err)
		}
		return windows.HWND(h)
	}
	path := filepath.Join(t.TempDir(), "config.json")
	d := &desktop{mon: widest(), hwnds: map[string]windows.HWND{}, cfg: loadConfig(path)}
	for _, side := range []string{"left", "right"} {
		d.hwnds[side] = open(side)
		d.frameless(d.hwnds[side])
		d.place(side, d.widthOf(side))
	}
	at := func(side string) (r rect) {
		winRect.Call(uintptr(d.hwnds[side]), uintptr(unsafe.Pointer(&r)))
		return
	}
	pump(200 * time.Millisecond)
	if l, r := at("left"), at("right"); l != sideRect(d.mon, "left", defaultWidth) || r != sideRect(d.mon, "right", defaultWidth) {
		t.Fatal("位置錯誤", l, r)
	}
	d.resize("right", d.mon.w()/4, true)
	d.resize("left", d.mon.w()*9/10, true)
	pump(100 * time.Millisecond)
	if l, r := at("left"), at("right"); r.w() != d.mon.w()/4 || r.Right != d.mon.Right || l.w() != d.mon.w()*maxWidth/1000 {
		t.Fatal("拖曳後的寬度錯誤", l, r)
	}
	if v := loadConfig(path).get(); v.Right != 250 || v.Left != maxWidth {
		t.Fatal("寬度沒有存檔", v)
	}
	game := open("game")
	exe, _ := os.Executable()
	if h := gameWindow(filepath.Base(exe)); h == 0 {
		t.Fatal("找不到遊戲視窗")
	}
	if gameWindow("NoSuchGame.exe") != 0 || d.focusGame() {
		t.Fatal("沒有遊戲時不應該切換焦點")
	}
	setForeground.Call(uintptr(game))
	pump(200 * time.Millisecond)
	go d.toggle()
	pump(600 * time.Millisecond)
	var p struct{ x, y int32 }
	user32.NewProc("GetCursorPos").Call(uintptr(unsafe.Pointer(&p)))
	if r := at("right"); windows.GetForegroundWindow() != d.hwnds["right"] || p.x < r.Left || p.x > r.Right {
		t.Fatal("沒有把游標叫到右面板", p, r)
	}
	setForeground.Call(uintptr(game))
	pump(200 * time.Millisecond)
	if windows.GetForegroundWindow() != game {
		t.Fatal("焦點沒有回到遊戲")
	}
}

func TestParseHotkey(t *testing.T) {
	for text, want := range map[string][2]uint32{"Ctrl+Alt+Q": {3, 'Q'}, "shift + F12": {4, 0x7b}, "F1": {0, 0x70}, "F": {0, 'F'}} {
		if mod, key, ok := parseHotkey(text); !ok || mod != want[0] || key != want[1] {
			t.Error(text, mod, key, ok)
		}
	}
	for _, text := range []string{"", "Ctrl", "A+B", "F25", "Ctrl+;"} {
		if _, _, ok := parseHotkey(text); ok {
			t.Error("應該拒絕", text)
		}
	}
}
