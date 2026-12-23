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

// 兩個真的視窗：驗證位置、拖曳、釘選、存檔，以及把焦點交給指定程序的視窗。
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
		d.restore(side)
	}
	at := func(side string) (r rect) {
		winRect.Call(uintptr(d.hwnds[side]), uintptr(unsafe.Pointer(&r)))
		return
	}
	pump(200 * time.Millisecond)
	if l, r := at("left"), at("right"); l != sideRect(d.mon, "left", defaultWidth) || r != sideRect(d.mon, "right", defaultWidth) {
		t.Fatal("位置錯誤", l, r)
	}
	// 按住左鍵拖曳：右面板的左下角，再移動整個左面板
	mouse := user32.NewProc("mouse_event")
	pull := func(side, edge string, x, y, dx, dy int32) {
		setCursorPos.Call(uintptr(x), uintptr(y))
		mouse.Call(2, 0, 0, 0, 0)
		pump(80 * time.Millisecond)
		go d.drag(side, edge)
		pump(80 * time.Millisecond)
		setCursorPos.Call(uintptr(x+dx), uintptr(y+dy))
		pump(80 * time.Millisecond)
		mouse.Call(4, 0, 0, 0, 0)
		pump(150 * time.Millisecond)
	}
	was := at("right")
	pull("right", "sw", was.Left+2, was.Bottom-3, -100, -200)
	if r := at("right"); r != (rect{was.Left - 100, was.Top, was.Right, was.Bottom - 200}) {
		t.Fatal("拖曳角落後的大小錯誤", was, r)
	}
	was = at("left")
	pull("left", "", was.Left+100, was.Top+10, 300, 150)
	if r := at("left"); r != (rect{was.Left + 300, was.Top + 150, was.Right + 300, was.Bottom + 150}) {
		t.Fatal("移動後的位置錯誤", was, r)
	}
	top := func(side string) bool {
		v, _, _ := user32.NewProc("GetWindowLongPtrW").Call(uintptr(d.hwnds[side]), ^uintptr(19)) // GWL_EXSTYLE
		return v&8 != 0
	}
	d.pin("left", false)
	if top("left") || !top("right") {
		t.Fatal("釘選狀態錯誤", top("left"), top("right"))
	}
	// 重新啟動後位置與釘選都保留
	l, r := at("left"), at("right")
	again := &desktop{mon: d.mon, hwnds: d.hwnds, cfg: loadConfig(path)}
	d.put("left", rect{0, 0, 400, 400})
	d.put("right", rect{0, 0, 400, 400})
	d.setTop("left", true)
	again.restore("left")
	again.restore("right")
	pump(100 * time.Millisecond)
	if at("left") != l || at("right") != r || top("left") || !top("right") {
		t.Fatal("沒有還原", at("left"), l, at("right"), r)
	}
	d.dock("left")
	if v := at("left"); v.Left != d.mon.Left || v.Top != d.mon.Top || v.Bottom != d.mon.Bottom || v.w() < l.w()-4 || v.w() > l.w() {
		t.Fatal("貼齊錯誤", v)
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
