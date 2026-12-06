#!/usr/bin/env python3
"""產生全站搜尋索引 data/search-index.js：每頁的標題、說明、各段標題（h2／h3）。

用法：python scripts/build_search.py
（GitHub Actions 在網頁有更動時會自動執行）
"""
import json, os, re, html

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, 'data', 'search-index.js')
SKIP_DIRS = {'.git', 'images', 'node_modules', 'data', 'scripts', 'tools', 'download'}
SKIP_FILES = {'404.html', 'archive.html'}
SUFFIX = re.compile(r'\s*[-|｜–]\s*Star Citizen.*$', re.I)


def text(s):
    s = re.sub(r'<(script|style)\b.*?</\1>', ' ', s, flags=re.S | re.I)
    s = re.sub(r'<[^>]+>', ' ', s)
    return re.sub(r'\s+', ' ', html.unescape(s)).strip()


def page(path, rel):
    with open(path, encoding='utf-8', errors='ignore') as f:
        src = f.read()
    m = re.search(r'<title>(.*?)</title>', src, re.S | re.I)
    title = SUFFIX.sub('', text(m.group(1))) if m else rel
    if rel == 'index.html':
        title = '首頁'
    m = re.search(r'<meta\s+name="description"\s+content="([^"]*)"', src, re.I)
    desc = html.unescape(m.group(1)).strip() if m else ''
    m = re.search(r'<meta\s+name="keywords"\s+content="([^"]*)"', src, re.I)
    keys = html.unescape(m.group(1)).strip() if m else ''
    heads, seen = [], set()
    for tag, attrs, inner in re.findall(r'<(h[1-3])\b([^>]*)>(.*?)</\1>', src, re.S | re.I):
        t = text(inner)
        if not t or len(t) > 80 or t in seen or '${' in t:
            continue
        seen.add(t)
        m = re.search(r'\bid="([^"]+)"', attrs)
        heads.append([t, m.group(1) if m else ''])
    # 沒有 id 的段落標題，用所在 section 的 id 當錨點
    for sec_id, body in re.findall(r'<section\b[^>]*\bid="([^"]+)"[^>]*>(.*?)</section>', src, re.S | re.I):
        for tag, inner in re.findall(r'<(h[1-3])\b[^>]*>(.*?)</\1>', body, re.S | re.I):
            t = text(inner)
            for h in heads:
                if h[0] == t and not h[1]:
                    h[1] = sec_id
    return {'u': rel, 't': title, 'd': desc[:200], 'k': keys[:200], 'h': heads[:40]}


def main():
    pages = []
    for d, dirs, files in os.walk(ROOT):
        dirs[:] = sorted(x for x in dirs if x not in SKIP_DIRS and not x.startswith('.'))
        for fn in sorted(files):
            if not fn.endswith('.html') or fn in SKIP_FILES:
                continue
            path = os.path.join(d, fn)
            rel = os.path.relpath(path, ROOT).replace(os.sep, '/')
            pages.append(page(path, rel))
    with open(OUT, 'w', encoding='utf-8') as f:
        f.write('// 由 scripts/build_search.py 自動產生，請勿手動修改\nwindow.SC_SEARCH = ')
        json.dump(pages, f, ensure_ascii=False, separators=(',', ':'))
        f.write(';\n')
    print(f'{len(pages)} pages, {os.path.getsize(OUT) // 1024} KB')


if __name__ == '__main__':
    main()
