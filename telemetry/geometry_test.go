package main

import "testing"

func TestDragRect(t *testing.T) {
	screens := []rect{{0, 0, 3440, 1440}, {3440, 0, 5360, 1080}}
	r := rect{100, 100, 700, 900}
	for _, c := range []struct {
		edge   string
		dx, dy int32
		want   rect
	}{
		{"", 50, 60, rect{150, 160, 750, 960}},
		{"", -95, -92, rect{0, 0, 600, 800}},           // 貼齊左上角，大小不變
		{"", 2735, 0, rect{2840, 100, 3440, 900}},      // 右邊貼齊
		{"e", 80, 500, rect{100, 100, 780, 900}},       // 只動一邊
		{"nw", 30, 40, rect{130, 140, 700, 900}},       // 角落
		{"s", 0, 535, rect{100, 100, 700, 1440}},       // 底部貼齊
		{"e", -5000, 0, rect{100, 100, 360, 900}},      // 不會小於下限
		{"n", 0, 5000, rect{100, 900 - 180, 700, 900}}, // 不會翻過去
	} {
		if got := dragRect(r, c.edge, c.dx, c.dy, screens); got != c.want {
			t.Error(c.edge, c.dx, c.dy, got, "應該是", c.want)
		}
	}
	if !reachable(rect{5000, 10, 5600, 500}, screens) || reachable(rect{6000, 0, 6600, 500}, screens) || reachable(rect{100, -400, 700, 100}, screens) {
		t.Error("螢幕外的判斷錯誤")
	}
}
