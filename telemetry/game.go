package main

import (
	"context"
	"encoding/json"
	"fmt"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/credentials/insecure"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
)

const streamMethod = "/sc.game.telemetry.v1.GameTelemetryService/TelemetryStream"

// rawCodec 直接收送位元組，不需要遊戲的 .proto 檔。
type rawCodec struct{}

func (rawCodec) Name() string { return "proto" }
func (rawCodec) Marshal(v any) ([]byte, error) {
	return *(v.(*[]byte)), nil
}
func (rawCodec) Unmarshal(data []byte, v any) error {
	*(v.(*[]byte)) = append([]byte(nil), data...)
	return nil
}

// follow 持續連線遊戲並把每個 frame 送進 hub，斷線會自動重連。
func follow(ctx context.Context, addr string, h *hub, cfg *config, l *link) {
	wait := time.Second
	for ctx.Err() == nil {
		attempt, cancel := context.WithCancel(ctx)
		changed := cfg.changed()
		go func() { // 換密碼時立刻重連
			select {
			case <-changed:
				cancel()
			case <-attempt.Done():
			}
		}()
		got, err := stream(attempt, addr, h, cfg.passphrase(), l)
		cancel()
		if ctx.Err() != nil {
			return
		}
		state := "waiting"
		if c := status.Code(err); c == codes.Unauthenticated || c == codes.PermissionDenied {
			state = "auth"
		}
		h.setStatus(state)
		if got {
			wait = time.Second
		}
		// 密碼錯誤就等使用者輸入，連續嘗試會被遊戲限流。
		delay := wait
		if state == "auth" {
			delay = time.Minute
		}
		select {
		case <-ctx.Done():
			return
		case <-changed:
			wait = time.Second
		case <-time.After(delay):
			wait = min(wait*2, 8*time.Second)
		}
	}
}

func stream(ctx context.Context, addr string, h *hub, pass string, l *link) (got bool, err error) {
	conn, err := grpc.NewClient(addr,
		grpc.WithTransportCredentials(insecure.NewCredentials()),
		grpc.WithNoProxy(),
		grpc.WithDefaultCallOptions(grpc.ForceCodec(rawCodec{})))
	if err != nil {
		return false, err
	}
	defer conn.Close()
	if pass != "" {
		ctx = metadata.AppendToOutgoingContext(ctx, "authorization", "Bearer "+pass)
	}
	st, err := conn.NewStream(ctx, &grpc.StreamDesc{ServerStreams: true}, streamMethod)
	if err != nil {
		return false, err
	}
	empty := []byte{}
	if err = st.SendMsg(&empty); err != nil {
		return false, err
	}
	if err = st.CloseSend(); err != nil {
		return false, err
	}
	for {
		var raw []byte
		if err = st.RecvMsg(&raw); err != nil {
			return got, err
		}
		if !got {
			got = true
			l.set(conn, pass)
			defer l.set(nil, "")
			h.setStatus("live")
		}
		frame, derr := decode(raw, streamResponse)
		if derr != nil {
			continue
		}
		msg, jerr := json.Marshal(frame)
		if jerr != nil {
			return got, fmt.Errorf("輸出 JSON：%w", jerr)
		}
		h.publish(msg)
	}
}
