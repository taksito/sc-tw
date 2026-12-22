# SC 寬螢幕遙測面板

讀取《星際公民》內建遙測串流的寬螢幕儀表板。左、中、右比例可以拖曳，中央是 3D 全像飛船。

- **使用方式**：見 [使用說明.txt](使用說明.txt)
- **網頁展示**：`ui/index.html`（沒有接收程式時自動使用展示資料；`?ship=MISC_Prospector` 可指定船型）

## 結構

| 檔案 | 內容 |
|---|---|
| `main.go`、`server.go` | 本機網頁伺服器（只綁 127.0.0.1:29420，會檢查 Host 與 Origin） |
| `game.go` | 連接遊戲 `127.0.0.1:2942` 的 gRPC 串流，自動重連 |
| `schema.go`、`decode.go` | 欄位表與解碼 |
| `ui/` | 面板介面，編譯時會包進執行檔 |

`schema.go` 中標 `guessed()` 的欄位（位置、合約、量子目的地、FPS 等）編號是照[官方文件](https://developers.robertsspaceindustries.com/sc/sdk/5.0.0/telemetry/)的欄位順序推定，尚未用真實遊戲驗證。

## 建置

```
go test ./...
GOOS=windows GOARCH=amd64 go build -trimpath -ldflags "-s -w" -o sc-telemetry-wide.exe .
```

飛船輪廓是本專案自製的簡化幾何，不含遊戲模型。
欄位編號參考 [Wild-Knight-Squadron/sc-telemetry](https://github.com/Wild-Knight-Squadron/sc-telemetry)（MIT）。非官方玩家工具，與 Cloud Imperium Games 無關。
