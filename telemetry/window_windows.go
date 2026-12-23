package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync/atomic"
	"syscall"
	"time"
	"unsafe"

	webview2 "github.com/jchv/go-webview2"
	"github.com/jchv/go-webview2/webviewloader"
	"golang.org/x/sys/windows"
)

var (
	user32              = windows.NewLazySystemDLL("user32.dll")
	getMessage          = user32.NewProc("GetMessageW")
	registerHotKey      = user32.NewProc("RegisterHotKey")
	setForeground       = user32.NewProc("SetForegroundWindow")
	setCursorPos        = user32.NewProc("SetCursorPos")
	setWindowPos        = user32.NewProc("SetWindowPos")
	setWindowLongPtr    = user32.NewProc("SetWindowLongPtrW")
	enumDisplayMonitors = user32.NewProc("EnumDisplayMonitors")
	postMessage         = user32.NewProc("PostMessageW")
	getWindowRect       = user32.NewProc("GetWindowRect")
	getCursorPos        = user32.NewProc("GetCursorPos")
	getAsyncKeyState    = user32.NewProc("GetAsyncKeyState")
	getSystemMetrics    = user32.NewProc("GetSystemMetrics")
	setDPIContext       = user32.NewProc("SetProcessDpiAwarenessContext")
)

func fail(text string) {
	windows.MessageBox(0, windows.StringToUTF16Ptr(text), windows.StringToUTF16Ptr("SC 遙測"), windows.MB_ICONERROR)
	os.Exit(1)
}

func monitors() (list []rect) {
	enumDisplayMonitors.Call(0, 0, syscall.NewCallback(func(_, _ uintptr, r *rect, _ uintptr) uintptr {
		list = append(list, *r)
		return 1
	}), 0)
	return list
}

// widest 回傳最寬的螢幕，也就是預設要放面板的寬螢幕。
func widest() (best rect) {
	for _, r := range monitors() {
		if r.w() > best.w() {
			best = r
		}
	}
	return best
}

const (
	hwndTop, hwndTopmost, hwndNoTopmost           = uintptr(0), ^uintptr(0), ^uintptr(1)
	swpNoSize, swpNoMove, swpNoZOrder             = 0x1, 0x2, 0x4
	swpNoActivate, swpFrameChanged                = 0x10, 0x20
	smSwapButton, vkLeftButton, vkRightButton int = 23, 1, 2
)

type desktop struct {
	mon      rect // 最寬的螢幕，預設位置用
	hwnds    map[string]windows.HWND
	cfg      *config
	dragging atomic.Bool
}

func (d *desktop) rectOf(side string) (r rect) {
	getWindowRect.Call(uintptr(d.hwnds[side]), uintptr(unsafe.Pointer(&r)))
	return r
}

func (d *desktop) put(side string, r rect) {
	setWindowPos.Call(uintptr(d.hwnds[side]), 0, uintptr(r.Left), uintptr(r.Top), uintptr(r.w()), uintptr(r.h()), swpNoActivate|swpFrameChanged|swpNoZOrder)
}

// restore 放回上次的位置；沒有紀錄，或那個螢幕已經不在，就用預設位置。
func (d *desktop) restore(side string) {
	r := sideRect(d.mon, side, d.cfg.get().legacyWidth(side))
	if v := d.cfg.window(side); v.W >= minPanelW && v.H >= minPanelH {
		if saved := (rect{int32(v.X), int32(v.Y), int32(v.X + v.W), int32(v.Y + v.H)}); reachable(saved, monitors()) {
			r = saved
		}
	}
	d.put(side, r)
	d.setTop(side, d.pinned(side))
}

func (d *desktop) save(side string) {
	r := d.rectOf(side)
	_ = d.cfg.setWindow(side, func(w *window) { w.X, w.Y, w.W, w.H = int(r.Left), int(r.Top), r.w(), r.h() })
}

func (d *desktop) pinned(side string) bool { return !d.cfg.window(side).Unpinned }

func (d *desktop) setTop(side string, on bool) {
	z := hwndNoTopmost
	if on {
		z = hwndTopmost
	}
	setWindowPos.Call(uintptr(d.hwnds[side]), z, 0, 0, 0, 0, swpNoSize|swpNoMove|swpNoActivate)
}

func (d *desktop) pin(side string, on bool) {
	if d.hwnds[side] != 0 {
		d.setTop(side, on)
		_ = d.cfg.setWindow(side, func(w *window) { w.Unpinned = !on })
	}
}

func leftDown() bool {
	key := vkLeftButton
	if v, _, _ := getSystemMetrics.Call(uintptr(smSwapButton)); v != 0 { // 左右鍵對調的滑鼠
		key = vkRightButton
	}
	v, _, _ := getAsyncKeyState.Call(uintptr(key))
	return v&0x8000 != 0
}

func cursor() (p struct{ X, Y int32 }) {
	getCursorPos.Call(uintptr(unsafe.Pointer(&p)))
	return p
}

// drag 跟著游標移動或縮放視窗，直到放開左鍵。
// 用螢幕座標計算，所以不受網頁縮放比例或游標離開視窗影響。
func (d *desktop) drag(side, edge string) {
	if d.hwnds[side] == 0 || !d.dragging.CompareAndSwap(false, true) {
		return
	}
	defer d.dragging.Store(false)
	from, start, screens := cursor(), d.rectOf(side), monitors()
	last := start
	for leftDown() {
		p := cursor()
		if r := dragRect(start, edge, p.X-from.X, p.Y-from.Y, screens); r != last {
			d.put(side, r)
			last = r
		}
		time.Sleep(8 * time.Millisecond)
	}
	if last != start {
		d.save(side)
	}
}

// dock 貼回所在螢幕的左側或右側並占滿高度，寬度不變。
func (d *desktop) dock(side string) {
	if d.hwnds[side] == 0 {
		return
	}
	r, mon := d.rectOf(side), d.mon
	best := 0
	for _, m := range monitors() {
		if v := r.overlap(m); v > best {
			best, mon = v, m
		}
	}
	d.put(side, sideRect(mon, side, min(r.w()*1000/mon.w(), 1000)))
	d.save(side)
}

func (d *desktop) quit() {
	for _, h := range d.hwnds {
		postMessage.Call(uintptr(h), 0x10, 0, 0) // WM_CLOSE
	}
}

func (d *desktop) ours(h windows.HWND) bool {
	for _, v := range d.hwnds {
		if v == h {
			return true
		}
	}
	return false
}

func (d *desktop) focusGame() bool {
	h := gameWindow("StarCitizen.exe")
	if h == 0 {
		return false
	}
	if windows.GetForegroundWindow() == h {
		return true
	}
	ok, _, _ := setForeground.Call(uintptr(h))
	return ok != 0
}

// gameWindow 只用系統的程序清單比對名稱，不會開啟或讀取遊戲程序。
func gameWindow(exe string) windows.HWND {
	snap, err := windows.CreateToolhelp32Snapshot(windows.TH32CS_SNAPPROCESS, 0)
	if err != nil {
		return 0
	}
	defer windows.CloseHandle(snap)
	pids := map[uint32]bool{}
	e := windows.ProcessEntry32{Size: uint32(unsafe.Sizeof(windows.ProcessEntry32{}))}
	for err = windows.Process32First(snap, &e); err == nil; err = windows.Process32Next(snap, &e) {
		if strings.EqualFold(windows.UTF16ToString(e.ExeFile[:]), exe) {
			pids[e.ProcessID] = true
		}
	}
	if len(pids) == 0 {
		return 0
	}
	var found windows.HWND
	_ = windows.EnumWindows(syscall.NewCallback(func(h windows.HWND, _ uintptr) uintptr {
		var pid uint32
		_, _ = windows.GetWindowThreadProcessId(h, &pid)
		if pids[pid] && windows.IsWindowVisible(h) {
			found = h
			return 0
		}
		return 1
	}), nil)
	return found
}

// toggle 是快速鍵的動作：在遊戲時把游標叫到右面板，在面板時回到遊戲。
func (d *desktop) toggle() {
	if d.ours(windows.GetForegroundWindow()) {
		d.focusGame()
		return
	}
	// 沒釘選的面板可能被遊戲蓋住，一起叫到前面
	for _, h := range d.hwnds {
		setWindowPos.Call(uintptr(h), hwndTop, 0, 0, 0, 0, swpNoSize|swpNoMove|swpNoActivate)
	}
	r := d.rectOf("right")
	setForeground.Call(uintptr(d.hwnds["right"]))
	// 遊戲失去焦點後才會放開游標，稍等一下再移動。
	time.Sleep(60 * time.Millisecond)
	setCursorPos.Call(uintptr(r.Left+(r.Right-r.Left)/2), uintptr(r.Top+(r.Bottom-r.Top)/4))
}

// parseHotkey 接受 Ctrl、Alt、Shift、Win 加一個字母、數字或 F1–F24。
func parseHotkey(text string) (mod, key uint32, ok bool) {
	for _, p := range strings.Split(strings.ToUpper(strings.ReplaceAll(text, " ", "")), "+") {
		switch p {
		case "ALT":
			mod |= 1
		case "CTRL":
			mod |= 2
		case "SHIFT":
			mod |= 4
		case "WIN":
			mod |= 8
		default:
			if key != 0 {
				return 0, 0, false
			}
			if n, err := strconv.Atoi(strings.TrimPrefix(p, "F")); err == nil && len(p) > 1 && p[0] == 'F' && n >= 1 && n <= 24 {
				key = uint32(0x70 + n - 1)
			} else if len(p) == 1 && (p[0] >= 'A' && p[0] <= 'Z' || p[0] >= '0' && p[0] <= '9') {
				key = uint32(p[0])
			} else {
				return 0, 0, false
			}
		}
	}
	return mod, key, key != 0
}

func (d *desktop) listenHotkey(text string) {
	mod, key, ok := parseHotkey(text)
	if ok {
		r, _, _ := registerHotKey.Call(0, 1, uintptr(mod|0x4000), uintptr(key)) // 0x4000：按住不重複
		ok = r != 0
	}
	if !ok {
		windows.MessageBox(0, windows.StringToUTF16Ptr("無法使用快速鍵 "+text+"，可能被其他程式佔用。\n可以在 config.json 的 hotkey 改成別的組合。"), windows.StringToUTF16Ptr("SC 遙測"), windows.MB_ICONWARNING)
		return
	}
	var msg struct {
		hwnd    windows.HWND
		message uint32
		wp, lp  uintptr
		time    uint32
		x, y    int32
		private uint32
	}
	for {
		r, _, _ := getMessage.Call(uintptr(unsafe.Pointer(&msg)), 0, 0, 0)
		if int32(r) <= 0 {
			return
		}
		if msg.message == 0x0312 { // WM_HOTKEY
			d.toggle()
		}
	}
}

func (d *desktop) frameless(h windows.HWND) {
	style := uintptr(0x80000000 | 0x10000000 | 0x02000000) // WS_POPUP | WS_VISIBLE | WS_CLIPCHILDREN
	setWindowLongPtr.Call(uintptr(h), ^uintptr(15), style) // GWL_STYLE = -16
}

func openWindows(url, dir string, full bool, cfg *config) (shell, func()) {
	setDPIContext.Call(^uintptr(3)) // PER_MONITOR_AWARE_V2 = -4
	d := &desktop{mon: widest(), hwnds: map[string]windows.HWND{}, cfg: cfg}
	if v, err := webviewloader.GetInstalledVersion(); err != nil || v == "" {
		return nil, browser(url, full, d)
	}
	if full {
		view := webview2.NewWithOptions(webview2.WebViewOptions{DataPath: filepath.Join(dir, "webview"), AutoFocus: true,
			WindowOptions: webview2.WindowOptions{Title: "SC 遙測", Width: uint(d.mon.w() * 9 / 10), Height: uint(d.mon.h() * 8 / 10), Center: true}})
		if view == nil {
			return nil, browser(url, full, d)
		}
		d.hwnds["full"] = windows.HWND(uintptr(view.Window()))
		d.setTop("full", d.pinned("full"))
		return d, func() { view.Navigate(url); view.Run() }
	}
	views := map[string]webview2.WebView{}
	for _, side := range []string{"left", "right"} {
		view := webview2.NewWithOptions(webview2.WebViewOptions{DataPath: filepath.Join(dir, "webview"), AutoFocus: true,
			WindowOptions: webview2.WindowOptions{Title: "SC 遙測 " + map[string]string{"left": "左", "right": "右"}[side], Width: 600, Height: 800}})
		if view == nil {
			fail("無法建立面板視窗。")
		}
		views[side], d.hwnds[side] = view, windows.HWND(uintptr(view.Window()))
		d.frameless(d.hwnds[side])
		d.restore(side)
	}
	go func() {
		runtime.LockOSThread()
		d.listenHotkey(cfg.hotkey())
	}()
	return d, func() {
		for side, view := range views {
			view.Navigate(url + "?side=" + side)
		}
		views["left"].Run() // 兩個視窗共用這條執行緒的訊息迴圈，關掉任一個就結束
	}
}

// browser 是沒有 WebView2 時的備案：用 Edge 或 Chrome 的 App 視窗，沒有自動回到遊戲的功能。
func browser(url string, full bool, d *desktop) func() {
	exe := ""
	for _, base := range []string{os.Getenv("ProgramFiles(x86)"), os.Getenv("ProgramFiles"), os.Getenv("LocalAppData")} {
		for _, p := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`} {
			if path := filepath.Join(base, p); exe == "" && base != "" {
				if _, err := os.Stat(path); err == nil {
					exe = path
				}
			}
		}
	}
	if exe == "" {
		_ = exec.Command("rundll32", "url.dll,FileProtocolHandler", url).Start()
	} else if full {
		_ = exec.Command(exe, "--app="+url).Start()
	} else {
		for _, side := range []string{"left", "right"} {
			r := sideRect(d.mon, side, d.cfg.get().legacyWidth(side))
			_ = exec.Command(exe, "--app="+url+"?side="+side, "--user-data-dir="+filepath.Join(filepath.Dir(d.cfg.path), side),
				"--window-position="+strconv.Itoa(int(r.Left))+","+strconv.Itoa(int(r.Top)), "--window-size="+strconv.Itoa(r.w())+","+strconv.Itoa(r.h())).Start()
		}
	}
	return func() {
		windows.MessageBox(0, windows.StringToUTF16Ptr("找不到 WebView2，改用瀏覽器視窗。\n按「確定」會停止面板。"), windows.StringToUTF16Ptr("SC 遙測"), windows.MB_ICONINFORMATION)
	}
}
