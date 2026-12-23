package main

import (
	"bufio"
	"context"
	"encoding/json"
	"io"
	"math"
	"net"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"testing/fstest"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/encoding/protowire"
)

func msg(n int, parts ...[]byte) []byte {
	var body []byte
	for _, p := range parts {
		body = append(body, p...)
	}
	return protowire.AppendBytes(protowire.AppendTag(nil, protowire.Number(n), protowire.BytesType), body)
}
func vint(n int, v uint64) []byte {
	return protowire.AppendVarint(protowire.AppendTag(nil, protowire.Number(n), protowire.VarintType), v)
}
func flt(n int, v float32) []byte {
	return protowire.AppendFixed32(protowire.AppendTag(nil, protowire.Number(n), protowire.Fixed32Type), math.Float32bits(v))
}
func packed(n int, vs ...float32) []byte {
	var body []byte
	for _, v := range vs {
		body = protowire.AppendFixed32(body, math.Float32bits(v))
	}
	return msg(n, body)
}

func shipFrame() []byte {
	return msg(3, msg(2,
		msg(2, []byte("AEGS_Gladius")),
		msg(8, msg(3, flt(1, 212.5), flt(6, math.MaxFloat32))),
		msg(10, flt(1, .5), packed(2, 1, .75, .5, .25)),
		msg(12, vint(1, 2)),
		msg(13, vint(1, 3), flt(2, .4), vint(4, 7)), // 4 應為訊息，型別不符要略過
		vint(99, 1), // 未來新增的欄位
	))
}

func TestDecode(t *testing.T) {
	out, err := decode(shipFrame(), streamResponse)
	if err != nil {
		t.Fatal(err)
	}
	st := out["vehicle"].(map[string]any)["state"].(map[string]any)
	ins := st["flight"].(map[string]any)["instruments"].(map[string]any)
	if ins["speed"] != 212.5 || ins["altitude"] != nil || ins["hydrogen_fuel"] != 0 {
		t.Errorf("儀表：%v", ins)
	}
	if _, ok := ins["quantum_fuel"]; ok {
		t.Error("沒送出的選用欄位不該補 0")
	}
	if f := st["shields"].(map[string]any)["faces"].([]any); len(f) != 4 || f[3] != .25 {
		t.Errorf("護盾面：%v", f)
	}
	qt := st["quantum_travel"].(map[string]any)
	if _, ok := qt["destination"]; ok || qt["state"] != "aligning" {
		t.Errorf("量子：%v", qt)
	}
	if _, ok := st["health"]; ok {
		t.Error("沒有船體資料時不該有 health")
	}
}

func TestDecodeRejectsTruncated(t *testing.T) {
	raw := shipFrame()
	if _, err := decode(raw[:len(raw)-3], streamResponse); err == nil {
		t.Error("截斷的資料應該回報錯誤")
	}
}

// 假遊戲：需要密碼，送一筆 frame 後保持連線。
func fakeGame(t *testing.T, pass string) string {
	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	srv := grpc.NewServer(grpc.ForceServerCodec(rawCodec{}), grpc.UnknownServiceHandler(func(_ any, st grpc.ServerStream) error {
		name, _ := grpc.MethodFromServerStream(st)
		md, _ := metadata.FromIncomingContext(st.Context())
		if v := md.Get("authorization"); len(v) != 1 || v[0] != "Bearer "+pass {
			return status.Error(codes.Unauthenticated, "bad passphrase")
		}
		var req []byte
		if err := st.RecvMsg(&req); err != nil {
			return err
		}
		switch name {
		case listMethod:
			raw := append(msg(1, msg(1, []byte("v_toggle_all_doors")), msg(2, []byte("doors"))), msg(1, msg(1, []byte("v_atc_request")))...)
			return st.SendMsg(&raw)
		case triggerMethod:
			code := uint64(2)
			if string(req) == string(msg(1, []byte("v_atc_request"))) {
				code = 1
			}
			raw := vint(1, code)
			return st.SendMsg(&raw)
		}
		for st.Context().Err() == nil {
			raw := shipFrame()
			if err := st.SendMsg(&raw); err != nil {
				return err
			}
			time.Sleep(20 * time.Millisecond)
		}
		return nil
	}))
	go srv.Serve(ln)
	t.Cleanup(srv.Stop)
	return ln.Addr().String()
}

func TestPassphraseThenLive(t *testing.T) {
	path := filepath.Join(t.TempDir(), "sub", "config.json")
	cfg, h, l := loadConfig(path), newHub(), &link{}
	ctx, cancel := context.WithCancel(context.Background())
	defer cancel()
	web := httptest.NewUnstartedServer(nil)
	host := web.Listener.Addr().String()
	web.Config.Handler = handler(h, cfg, l, &gearLog{}, nil, fstest.MapFS{"index.html": {Data: []byte("ok")}}, host)
	web.Start()
	defer web.Close()
	go follow(ctx, fakeGame(t, "secret pass"), h, cfg, l)

	req, _ := http.NewRequestWithContext(ctx, "GET", web.URL+"/api/stream", nil)
	res, err := http.DefaultClient.Do(req)
	if err != nil {
		t.Fatal(err)
	}
	defer res.Body.Close()
	time.AfterFunc(10*time.Second, cancel)
	lines := bufio.NewScanner(res.Body)
	sent, live := false, false
	for lines.Scan() {
		line := lines.Text()
		if line == "data: auth" && !sent {
			sent = true
			r, err := http.Post(web.URL+"/api/passphrase", "application/json", strings.NewReader(`{"passphrase":"secret pass"}`))
			if err != nil || r.StatusCode != http.StatusNoContent {
				t.Fatal(r, err)
			}
		}
		live = live || line == "data: live"
		if d, ok := strings.CutPrefix(line, "data: {"); ok {
			var v map[string]any
			if err := json.Unmarshal([]byte("{"+d), &v); err != nil || v["vehicle"] == nil {
				t.Fatal(d, err)
			}
			if !sent || !live {
				t.Errorf("狀態順序不對：sent=%v live=%v", sent, live)
			}
			if loadConfig(path).passphrase() != "secret pass" {
				t.Error("密碼沒有存檔")
			}
			post := func(path, body string) string {
				r, err := http.Post(web.URL+path, "application/json", strings.NewReader(body))
				if err != nil {
					t.Fatal(err)
				}
				defer r.Body.Close()
				b, _ := io.ReadAll(r.Body)
				return strings.TrimSpace(string(b))
			}
			if got := post("/api/trigger", `{"action":"v_atc_request"}`); got != `{"status":"ok"}` {
				t.Errorf("塔台：%s", got)
			}
			if got := post("/api/trigger", `{"action":"nope"}`); got != `{"status":"unknown_action"}` {
				t.Errorf("不存在的操作：%s", got)
			}
			res, err := http.Get(web.URL + "/api/actions")
			if err != nil {
				t.Fatal(err)
			}
			defer res.Body.Close()
			if b, _ := io.ReadAll(res.Body); strings.Count(string(b), `"name"`) != 2 {
				t.Errorf("清單：%s", b)
			}
			return
		}
	}
	t.Fatal("沒有收到資料")
}

func TestRejectsOtherSites(t *testing.T) {
	cfg := loadConfig(filepath.Join(t.TempDir(), "c.json"))
	hd := handler(newHub(), cfg, &link{}, &gearLog{}, nil, fstest.MapFS{}, "127.0.0.1:29420")
	for _, c := range []struct{ host, origin string }{{"evil.example:29420", ""}, {"127.0.0.1:29420", "https://evil.example"}} {
		r := httptest.NewRequest("POST", "/api/passphrase", strings.NewReader(`{"passphrase":"x"}`))
		r.Host = c.host
		if c.origin != "" {
			r.Header.Set("Origin", c.origin)
		}
		w := httptest.NewRecorder()
		hd.ServeHTTP(w, r)
		if w.Code != http.StatusForbidden || cfg.passphrase() != "" {
			t.Errorf("%v 應被拒絕，得到 %d", c, w.Code)
		}
	}
}
