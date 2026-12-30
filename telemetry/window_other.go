//go:build !windows

package main

import (
	"fmt"
	"os"
)

func fail(text string) {
	fmt.Fprintln(os.Stderr, text)
	os.Exit(1)
}

// 非 Windows 只提供本機服務，用瀏覽器開啟網址即可。
func openWindows(url, _ string, _ bool, _ *config) (shell, func()) {
	fmt.Println(url)
	return nil, func() { select {} }
}
