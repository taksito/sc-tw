package main

import (
	"errors"
	"math"
	"unicode/utf8"

	"google.golang.org/protobuf/encoding/protowire"
)

var errWire = errors.New("無法解析的遙測資料")

// decode 依欄位表把 protobuf 位元組轉成可直接輸出 JSON 的 map。
// 不認得的欄位會略過，所以遊戲改版新增欄位時仍能運作。
func decode(data []byte, sc schema) (map[string]any, error) {
	out := map[string]any{}
	for len(data) > 0 {
		num, typ, n := protowire.ConsumeTag(data)
		if n < 0 {
			return nil, errWire
		}
		data = data[n:]
		size := protowire.ConsumeFieldValue(num, typ, data)
		if size < 0 {
			return nil, errWire
		}
		raw := data[:size]
		data = data[size:]
		fd, ok := sc[int(num)]
		if !ok {
			continue
		}
		vals, err := fd.values(typ, raw)
		if err != nil {
			if fd.guess {
				continue
			}
			return nil, err
		}
		if fd.repeated {
			list, _ := out[fd.name].([]any)
			out[fd.name] = append(list, vals...)
		} else if len(vals) > 0 {
			out[fd.name] = vals[len(vals)-1]
		}
	}
	// proto3 不會送出等於預設值的純量，補回來避免畫面誤判成「沒有資料」。
	for _, fd := range sc {
		if _, ok := out[fd.name]; ok || fd.optional || fd.repeated {
			continue
		}
		switch fd.kind {
		case kBool:
			out[fd.name] = false
		case kInt, kFloat, kDouble:
			out[fd.name] = 0
		case kString, kEnum:
			out[fd.name] = ""
		}
	}
	return out, nil
}

func (fd field) values(typ protowire.Type, raw []byte) ([]any, error) {
	switch fd.kind {
	case kBool, kInt, kEnum:
		if typ != protowire.VarintType {
			return nil, errWire
		}
		v, _ := protowire.ConsumeVarint(raw)
		switch fd.kind {
		case kBool:
			return []any{v != 0}, nil
		case kInt:
			return []any{int64(v)}, nil
		}
		if v < uint64(len(fd.enum)) {
			return []any{fd.enum[v]}, nil
		}
		return []any{"unknown"}, nil
	case kFloat:
		if fd.repeated && typ == protowire.BytesType { // packed
			body, _ := protowire.ConsumeBytes(raw)
			var list []any
			for len(body) > 0 {
				v, n := protowire.ConsumeFixed32(body)
				if n < 0 {
					return nil, errWire
				}
				list = append(list, number(float64(math.Float32frombits(v))))
				body = body[n:]
			}
			return list, nil
		}
		if typ != protowire.Fixed32Type {
			return nil, errWire
		}
		v, _ := protowire.ConsumeFixed32(raw)
		return []any{number(float64(math.Float32frombits(v)))}, nil
	case kDouble:
		if typ != protowire.Fixed64Type {
			return nil, errWire
		}
		v, _ := protowire.ConsumeFixed64(raw)
		return []any{number(math.Float64frombits(v))}, nil
	}
	if typ != protowire.BytesType {
		return nil, errWire
	}
	body, _ := protowire.ConsumeBytes(raw)
	if fd.kind == kString {
		if !utf8.Valid(body) {
			return nil, errWire
		}
		return []any{string(body)}, nil
	}
	v, err := decode(body, fd.msg)
	if err != nil {
		return nil, err
	}
	return []any{v}, nil
}

// 遊戲用 FLT_MAX 表示「沒有參考值」（例如太空中的高度）；JSON 也不接受 NaN／Inf。
func number(v float64) any {
	if math.IsNaN(v) || math.Abs(v) > 1e30 {
		return nil
	}
	return v
}
