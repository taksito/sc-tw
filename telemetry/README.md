# SC 寬螢幕遙測面板

《星際公民》的寬螢幕儀表板。左、右各一個可自由移動、縮放、釘選的視窗，中間留給遊戲。顯示官方遙測資料和 3D 全像飛船，也能用滑鼠按按鈕操作飛船（呼叫塔台、艙門、起落架等）。

- **使用方式**：見 [使用說明.txt](使用說明.txt)
- **網頁展示**：`ui/index.html`（沒有接收程式時自動使用展示資料；`?ship=MISC_Prospector` 可指定船型）

## 結構

| 檔案 | 內容 |
|---|---|
| `main.go`、`server.go` | 本機網頁伺服器（只綁 127.0.0.1:29420，會檢查 Host 與 Origin） |
| `game.go` | 連接遊戲 `127.0.0.1:2942` 的 gRPC 串流，自動重連 |
| `actions.go` | 列出並送出官方允許的操作 |
| `geometry.go` | 視窗移動、縮放與貼齊的計算 |
| `window_windows.go` | 左右視窗（WebView2）、快速鍵、把焦點還給遊戲 |
| `gear.go` | 從 Game.log 讀取玩家自己的人物裝備（只讀） |
| `ui/person.js`、`ui/hologram.js` | 自製的人物與飛船全像圖 |
| `schema.go`、`decode.go` | 欄位表與解碼 |
| `ui/` | 面板介面，編譯時會包進執行檔 |

`schema.go` 的欄位編號對照[官方 SDK 5.0.4](https://github.com/cig-oss/starcitizen-sdk) 的 proto。遊戲改版後請重新核對。

## 操作按鈕的限制

依照[官方說明](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/)與 SDK 授權，只在玩家按下按鈕時送出一個操作。不要加入巨集、排程，或依遙測資料自動觸發的功能。

## 建置

```
go test ./...                                  # 在 Windows 上會另外測試視窗與焦點
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w -H windowsgui" -o sc-telemetry-wide.exe .
```

飛船和人物是本專案自製的簡化幾何，不含遊戲模型，也不使用其他工具的檔案。

非官方玩家工具，與 Cloud Imperium Games 無關。
