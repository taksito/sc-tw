package main

import (
	"context"
	"errors"
	"sync"
	"time"

	"google.golang.org/grpc"
	"google.golang.org/grpc/codes"
	"google.golang.org/grpc/metadata"
	"google.golang.org/grpc/status"
	"google.golang.org/protobuf/encoding/protowire"
)

const (
	listMethod    = "/sc.game.telemetry.v1.GameTelemetryService/ListTriggerableActions"
	triggerMethod = "/sc.game.telemetry.v1.GameTelemetryService/TriggerGameAction"
)

var (
	actionList = schema{1: m("actions", schema{1: s("name"), 2: s("category"), 3: b("holdable")}).many()}

	triggerResult = schema{1: e("status", []string{"unspecified", "ok", "unknown_action", "map_inactive", "rate_limited", "failed", "hold_not_allowed", "filtered"})}
)

// link 是目前與遊戲的連線，給操作按鈕使用。只在玩家按下按鈕時才會送出操作。
type link struct {
	mu   sync.Mutex
	conn *grpc.ClientConn
	pass string
}

func (l *link) set(c *grpc.ClientConn, pass string) {
	l.mu.Lock()
	defer l.mu.Unlock()
	l.conn, l.pass = c, pass
}

var errOffline = errors.New("offline")

func (l *link) call(ctx context.Context, method string, req []byte, sc schema) (map[string]any, error) {
	l.mu.Lock()
	conn, pass := l.conn, l.pass
	l.mu.Unlock()
	if conn == nil {
		return nil, errOffline
	}
	ctx, cancel := context.WithTimeout(ctx, 3*time.Second)
	defer cancel()
	if pass != "" {
		ctx = metadata.AppendToOutgoingContext(ctx, "authorization", "Bearer "+pass)
	}
	var raw []byte
	if err := conn.Invoke(ctx, method, &req, &raw); err != nil {
		return nil, err
	}
	return decode(raw, sc)
}

func (l *link) list(ctx context.Context) ([]any, error) {
	out, err := l.call(ctx, listMethod, []byte{}, actionList)
	if err != nil {
		return nil, err
	}
	list, _ := out["actions"].([]any)
	return list, nil
}

func (l *link) trigger(ctx context.Context, name string) (string, error) {
	req := protowire.AppendString(protowire.AppendTag(nil, 1, protowire.BytesType), name)
	out, err := l.call(ctx, triggerMethod, req, triggerResult)
	if err != nil {
		return "", err
	}
	v, _ := out["status"].(string)
	return v, nil
}

// reason 把連線錯誤轉成面板看得懂的代號。
func reason(err error) string {
	if errors.Is(err, errOffline) {
		return "offline"
	}
	switch status.Code(err) {
	case codes.Unimplemented:
		return "unsupported" // 4.10 只能讀取
	case codes.PermissionDenied, codes.FailedPrecondition:
		return "disabled"
	case codes.Unavailable:
		return "offline"
	}
	return "error"
}
