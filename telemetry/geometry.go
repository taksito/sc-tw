package main

import "strings"

type rect struct{ Left, Top, Right, Bottom int32 }

func (r rect) w() int { return int(r.Right - r.Left) }
func (r rect) h() int { return int(r.Bottom - r.Top) }

func (r rect) overlap(o rect) int {
	w, h := min(r.Right, o.Right)-max(r.Left, o.Left), min(r.Bottom, o.Bottom)-max(r.Top, o.Top)
	if w <= 0 || h <= 0 {
		return 0
	}
	return int(w) * int(h)
}

const (
	minPanelW, minPanelH = 260, 180
	snapDistance         = 12 // 靠近螢幕邊緣幾個像素時自動貼齊
	defaultWidth         = 190
)

// sideRect 是預設位置：貼在螢幕左或右側，寬度是螢幕的千分比，中間留給遊戲。
func sideRect(mon rect, side string, permille int) rect {
	w := int32(mon.w() * permille / 1000)
	r := mon
	if side == "left" {
		r.Right = r.Left + w
	} else {
		r.Left = r.Right - w
	}
	return r
}

// dragRect 算出游標移動 dx、dy 之後的視窗位置。
// edge 由 n、s、e、w 組成，代表正在拖曳的邊；空字串代表移動整個視窗。
func dragRect(r rect, edge string, dx, dy int32, screens []rect) rect {
	near := func(v int32, pick func(rect) [2]int32) int32 {
		for _, m := range screens {
			for _, e := range pick(m) {
				if d := e - v; d >= -snapDistance && d <= snapDistance {
					return d
				}
			}
		}
		return 0
	}
	xs := func(m rect) [2]int32 { return [2]int32{m.Left, m.Right} }
	ys := func(m rect) [2]int32 { return [2]int32{m.Top, m.Bottom} }
	if edge == "" {
		r.Left, r.Right, r.Top, r.Bottom = r.Left+dx, r.Right+dx, r.Top+dy, r.Bottom+dy
		sx, sy := near(r.Left, xs), near(r.Top, ys)
		if sx == 0 {
			sx = near(r.Right, xs)
		}
		if sy == 0 {
			sy = near(r.Bottom, ys)
		}
		return rect{r.Left + sx, r.Top + sy, r.Right + sx, r.Bottom + sy}
	}
	if strings.Contains(edge, "w") {
		r.Left += dx
		r.Left = min(r.Left+near(r.Left, xs), r.Right-minPanelW)
	}
	if strings.Contains(edge, "e") {
		r.Right += dx
		r.Right = max(r.Right+near(r.Right, xs), r.Left+minPanelW)
	}
	if strings.Contains(edge, "n") {
		r.Top += dy
		r.Top = min(r.Top+near(r.Top, ys), r.Bottom-minPanelH)
	}
	if strings.Contains(edge, "s") {
		r.Bottom += dy
		r.Bottom = max(r.Bottom+near(r.Bottom, ys), r.Top+minPanelH)
	}
	return r
}

func validEdge(e string) bool {
	switch e {
	case "", "n", "s", "e", "w", "ne", "nw", "se", "sw":
		return true
	}
	return false
}

// reachable 檢查視窗的標題列是否至少有一段在某個螢幕上，否則拔掉螢幕後會找不到視窗。
func reachable(r rect, screens []rect) bool {
	head := rect{r.Left, r.Top, r.Right, r.Top + 30}
	for _, m := range screens {
		if head.overlap(m) >= 100*20 {
			return true
		}
	}
	return false
}
