package main

import (
	"context"
	"os"
	"path/filepath"
	"testing"
	"time"
)

func TestGearFromLog(t *testing.T) {
	dir := t.TempDir()
	path := filepath.Join(dir, "LIVE", "Game.log")
	_ = os.MkdirAll(filepath.Dir(path), 0o755)
	const a = "<2026-12-22T10:00:00.000Z> [Notice] <Legacy login response> [CIG-net] User Login Success - Handle[Me] - Time[1]\n" +
		"<x> [Notice] <AttachmentReceived> Player[Me] Attachment[behr_rifle_ballistic_01_123, behr_rifle_ballistic_01, 123] Status[persistent] Port[wep_stocked_2] Elapsed[1.0] [Team][Inventory]\n" +
		"<x> [Notice] <AttachmentReceived> Player[Other] Attachment[a_1, a, 1] Status[local] Port[wep_stocked_2] Elapsed[1.0]\n"
	if err := os.WriteFile(path, []byte(a+"<x> <AttachmentReceived> Player[Me] Attachm"), 0o644); err != nil {
		t.Fatal(err)
	}
	g := &gearLog{}
	ctx, cancel := context.WithCancel(context.Background())
	done := make(chan struct{})
	go func() { g.follow(ctx, func() string { return dir }, 10*time.Millisecond); close(done) }()
	defer func() { cancel(); <-done }()
	wait := func(port, want string) {
		t.Helper()
		for range 200 {
			if g.get("")["items"].(map[string]string)[port] == want {
				return
			}
			time.Sleep(10 * time.Millisecond)
		}
		t.Fatal(port, "應該是", want, g.get(""))
	}
	wait("wep_stocked_2", "behr_rifle_ballistic_01")
	f, _ := os.OpenFile(path, os.O_APPEND|os.O_WRONLY, 0o644)
	_, _ = f.WriteString("ent[h_9, h, 9] Status[persistent] Port[Armor_Helmet]\n")
	f.Close()
	wait("Armor_Helmet", "h") // 分兩次寫完的一行
	if n := len(g.get("")["items"].(map[string]string)); n != 2 {
		t.Fatal("混到別人的裝備", n)
	}
	_ = os.WriteFile(path, []byte("new session\n"), 0o644)
	wait("Armor_Helmet", "") // 遊戲重開
}
