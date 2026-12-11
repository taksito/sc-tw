#!/usr/bin/env python3
"""Discord 推播：官方公告、官方影片、PTU 公告有新的時候，送到 Discord 頻道（Webhook）。

讀網站的三個資料檔（data/news.json、data/videos.json、data/ptu-notes.json），
和 data/discord-sent.json 比對，只推還沒推過的。第一次執行只記錄目前的消息，不推播，避免洗版。
加 --test 會發送最新一則（標題前加【測試】），不寫入記錄。

環境變數（兩種擇一，都沒設定就直接跳過）：
  Webhook：
    DISCORD_WEBHOOK_URL       頻道的 Webhook 網址
    DISCORD_WEBHOOK_URL_PTU   選填；PTU 公告改送到這個頻道
  Bot：
    DISCORD_BOT_TOKEN         Discord 開發者後台 Bot 的 Token
    DISCORD_CHANNEL_ID        要發文的頻道 ID（可以用逗號分隔多個頻道）
    DISCORD_CHANNEL_ID_PTU    選填；PTU 公告改送到這些頻道
"""
import json, os, sys, time, datetime, urllib.request, urllib.error

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
SENT = os.path.join(ROOT, 'data', 'discord-sent.json')
SITE = 'https://taksito.github.io/sc-tw/'
MAX_PER_RUN = 6        # 一次最多推幾則，避免洗版
MAX_AGE = 4 * 86400    # 超過 4 天的舊消息不推
UA = 'sc-tw-discord-notify/1.0 (+https://taksito.github.io/sc-tw/)'
COLORS = {'news': 0x00D2FF, 'video': 0xF43F5E, 'ptu': 0xF59E0B}
LABEL = {'news': '📄 官方公告', 'video': '🎬 官方影片', 'ptu': '🧪 PTU 公告'}


def load(name, key):
    try:
        with open(os.path.join(ROOT, 'data', name), encoding='utf-8') as f:
            return json.load(f).get(key) or []
    except FileNotFoundError:
        return []


def norm(t):
    t = (t or '').lower()
    if t.startswith('star citizen |'):
        t = t.split('|', 1)[1]
    return ''.join(c for c in t if c.isalnum())


def collect():
    """回傳 [(key, kind, time, embed)]，只收已經翻譯完成的。"""
    out = []
    videos = load('videos.json', 'items')
    vtitles = {norm(v.get('title')) for v in videos}
    for v in videos:
        if v.get('status') != 'done':
            continue
        out.append((f"video:{v['id']}", 'video', int(v.get('time') or 0), {
            'title': v.get('title_zh') or v.get('title'),
            'url': SITE + 'news.html#timeline',
            'description': (v.get('summary') or '') + f"\n\n▶️ [看官方影片]({v.get('url')})",
            'image': {'url': v.get('thumb')} if v.get('thumb') else None}))
    for n in load('news.json', 'items'):
        if not n.get('title_zh') or norm(n.get('title')) in vtitles:  # 還沒翻譯好、或和影片重複
            continue
        out.append((f"news:{n['id']}", 'news', int(n.get('time') or 0), {
            'title': n.get('title_zh'),
            'url': SITE + f"official-news.html#n{n['id']}",
            'description': n.get('summary') or '',
            'thumbnail': {'url': n['image']} if n.get('image') else None}))
    for p in load('ptu-notes.json', 'posts'):
        title = p.get('highlight') or p.get('title')
        if not title:
            continue
        ver = f"Alpha {p.get('version')} {p.get('kind') or 'PTU'}" if p.get('version') else 'PTU'
        desc = f"{ver}（Build {p.get('build')}）" if p.get('build') else ver
        if p.get('audience'):
            desc += f"・{p['audience']}"
        out.append((f"ptu:{p['id']}", 'ptu', int(p.get('time') or 0), {
            'title': title, 'url': SITE + 'ptu-tracker.html', 'description': desc}))
    return out


def send(target, body):
    """target 是 ('webhook', 網址) 或 ('bot', 頻道 ID)"""
    how, val = target
    if how == 'bot':
        url = f'https://discord.com/api/v10/channels/{val}/messages'
        headers = {'Content-Type': 'application/json', 'User-Agent': UA, 'Authorization': 'Bot ' + os.environ['DISCORD_BOT_TOKEN'].strip()}
        body = {k: v for k, v in body.items() if k != 'username'}  # Bot 用自己的名稱
    else:
        url, headers = val, {'Content-Type': 'application/json', 'User-Agent': UA}
    data = json.dumps(body).encode('utf-8')
    for attempt in range(3):
        req = urllib.request.Request(url, data=data, method='POST', headers=headers)
        try:
            urllib.request.urlopen(req, timeout=30).read()
            return True
        except urllib.error.HTTPError as err:
            if err.code == 429:  # 太快，照 Discord 說的時間再等
                try:
                    wait = float(json.loads(err.read().decode()).get('retry_after', 2))
                except Exception:
                    wait = 2
                time.sleep(wait + 0.5)
                continue
            msg = err.read().decode('utf-8', 'ignore')[:200]
            hint = {401: '（Token 錯誤）', 403: '（Bot 在這個頻道沒有「檢視頻道／傳送訊息／嵌入連結」權限）', 404: '（找不到頻道，ID 錯了或 Bot 不在那個伺服器）'}.get(err.code, '')
            print(f'  Discord HTTP {err.code}{hint}: {msg}')
            return False
        except Exception as err:
            print(f'  Discord error: {err!r}')
            time.sleep(3)
    return False


def post(targets, embed, kind, t):
    e = {k: v for k, v in embed.items() if v}
    e['title'] = str(e.get('title', ''))[:250]
    e['description'] = str(e.get('description', ''))[:1500]
    e['color'] = COLORS[kind]
    e['author'] = {'name': LABEL[kind]}
    e['footer'] = {'text': 'SC TW Guide・Star Citizen 繁體中文'}
    e['timestamp'] = datetime.datetime.fromtimestamp(t, datetime.timezone.utc).isoformat()
    body = {'username': 'SC TW 情報站', 'embeds': [e]}
    ok = False
    for tg in targets:
        ok = send(tg, body) or ok
    return ok

def main():
    env = lambda k: os.environ.get(k, '').strip()
    ids = lambda v: [x.strip() for x in v.split(',') if x.strip()]
    if env('DISCORD_BOT_TOKEN') and env('DISCORD_CHANNEL_ID'):
        main_t = [('bot', c) for c in ids(env('DISCORD_CHANNEL_ID'))]
        ptu_t = [('bot', c) for c in ids(env('DISCORD_CHANNEL_ID_PTU'))] or main_t
        print(f'用 Bot 推播到 {len(main_t)} 個頻道')
    elif env('DISCORD_WEBHOOK_URL'):
        main_t = [('webhook', env('DISCORD_WEBHOOK_URL'))]
        ptu_t = [('webhook', env('DISCORD_WEBHOOK_URL_PTU'))] if env('DISCORD_WEBHOOK_URL_PTU') else main_t
        print('用 Webhook 推播')
    else:
        print('沒有設定 Discord（DISCORD_BOT_TOKEN＋DISCORD_CHANNEL_ID 或 DISCORD_WEBHOOK_URL），跳過推播')
        return
    items = collect()
    if '--test' in sys.argv:
        # 測試：發送最新一則（不論是否推過），不寫入記錄
        if not items:
            print('沒有任何消息可以測試')
            return
        key, kind, t, embed = max(items, key=lambda x: x[2])
        embed = dict(embed, title='【測試】' + str(embed.get('title', '')))
        print(f'test push {key} {embed["title"]}')
        if not post(ptu_t if kind == 'ptu' else main_t, embed, kind, t):
            sys.exit('測試發送失敗，請檢查 Webhook 網址或 Bot 設定')
        print('測試發送成功')
        return
    try:
        with open(SENT, encoding='utf-8') as f:
            sent = json.load(f)
    except FileNotFoundError:
        sent = None
    if sent is None or '--init' in sys.argv:
        # 第一次：把現有的都當成推過了，之後才開始推新的
        sent = {'sent': sorted(k for k, *_ in items)}
        print(f'初始化：記錄 {len(sent["sent"])} 則，不推播')
    else:
        done = set(sent.get('sent', []))
        now = time.time()
        new = sorted([x for x in items if x[0] not in done and now - x[2] < MAX_AGE], key=lambda x: x[2])
        for key, kind, t, embed in new[:MAX_PER_RUN]:
            print(f'push {key} {embed["title"]}')
            if post(ptu_t if kind == 'ptu' else main_t, embed, kind, t):
                done.add(key)
            time.sleep(1.5)
        # 太舊而沒推的也記下來，免得之後又跑出來
        done |= {x[0] for x in items if now - x[2] >= MAX_AGE}
        sent = {'sent': sorted(done & {x[0] for x in items})}  # 只留資料檔裡還在的
    with open(SENT, 'w', encoding='utf-8') as f:
        json.dump(sent, f, ensure_ascii=False, indent=0)
        f.write('\n')


if __name__ == '__main__':
    main()
