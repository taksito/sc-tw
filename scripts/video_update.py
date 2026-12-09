#!/usr/bin/env python3
"""官方影片追蹤：檢查 Star Citizen 官方 YouTube 頻道有沒有新影片，用 Gemini 看影片寫成繁體中文新聞重點，放到「官方最新消息展望台」。

用法：
  python scripts/video_update.py            # 檢查新影片、整理重點、寫回 data/videos.json 與 data/videos.js
  python scripts/video_update.py --test     # 只抓清單並整理最新 1 部影片印出來，不寫檔

環境變數：
  GEMINI_API_KEY   必填（GitHub Secrets，跟官方消息追蹤台共用）
  GEMINI_MODEL     選填
"""
import json, os, re, sys, time, datetime, urllib.error
import xml.etree.ElementTree as ET

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from news_update import http_get, post_json, load_glossary  # noqa: E402

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
DATA_JSON = os.path.join(ROOT, 'data', 'videos.json')
DATA_JS = os.path.join(ROOT, 'data', 'videos.js')
CHANNEL = 'UCTeLqJq1mXUX5WWoNXLmOIA'  # Star Citizen 官方頻道
FEED = f'https://www.youtube.com/feeds/videos.xml?channel_id={CHANNEL}'
MAX_ITEMS = 20      # 網頁最多保留幾部
PER_RUN = 2         # 每次最多整理幾部（免費額度有限）
MAX_TRIES = 4       # 一直失敗的影片最多重試幾次
BACKFILL_DAYS = 21  # 只整理最近幾天內發布的影片
TZ8 = datetime.timezone(datetime.timedelta(hours=8))

PROMPT = """你是 Star Citizen 繁體中文攻略網站「官方最新消息展望台」的編輯。請看這部 Star Citizen 官方 YouTube 影片，寫成一篇給台灣玩家看的中文新聞重點，輸出一個 JSON 物件：

- "title_zh"：中文新聞標題（點出影片最重要的內容，30 字以內）
- "summary"：一到兩句中文摘要（60 字以內）
- "tag"：從這些選一個：改版、載具、飛船、活動、開發進度、直播、宣傳片、其他
- "lead"：導言，兩到四句，說明這部影片在講什麼、對玩家有什麼影響
- "sections"：重點整理，格式 [{"h": "段落標題", "items": ["重點1", "重點2"]}]，依影片內容分 2～6 段，每段 2～8 點，
  用自己的話整理，不要逐句翻譯；只寫影片裡真的有講或畫面上真的有出現的內容，不要自己猜或加料
- "note"：玩家要特別注意的事（例如限制、還沒上線、要準備什麼），沒有就給空字串
- "has_speech"：影片有沒有人講解（純音樂、氛圍、宣傳片給 false，這種影片 sections 可以只有 1 段、簡短描述畫面）

翻譯規則：
- 台灣用語的繁體中文
- 飛船、載具名稱寫成「英文（中文）」，名稱對照表有的一定照用；對照表沒有的直接保留英文
- 廠商、星系、地名、人名保留英文（Nyx、Greycat、Anvil），aUEC、SCU、PTU、Alpha 5.0 保留英文
- Warbond 翻成「戰爭債券」，LTI 翻成「終身保險」，med bed 翻成「醫療床」

只輸出 JSON。

【名稱對照表】
__GLOSSARY__

【影片資訊】
標題：__TITLE__
說明：__DESC__
"""


def parse_feed(text):
    ns = {'a': 'http://www.w3.org/2005/Atom', 'yt': 'http://www.youtube.com/xml/schemas/2015', 'media': 'http://search.yahoo.com/mrss/'}
    root = ET.fromstring(text.strip().encode('utf-8'))
    out = []
    for e in root.findall('a:entry', ns):
        vid = e.findtext('yt:videoId', namespaces=ns)
        link = e.find('a:link', ns)
        href = link.get('href') if link is not None else ''
        if not vid or '/shorts/' in href:  # Shorts 跳過
            continue
        pub = e.findtext('a:published', namespaces=ns) or ''
        try:
            dt = datetime.datetime.fromisoformat(pub.replace('Z', '+00:00'))
        except Exception:
            dt = datetime.datetime.now(datetime.timezone.utc)
        g = e.find('media:group', ns)
        desc = g.findtext('media:description', namespaces=ns) if g is not None else ''
        desc = (desc or '').split('------')[0].strip()  # 去掉每部都一樣的頻道介紹
        out.append({'id': vid, 'title': (e.findtext('a:title', namespaces=ns) or '').strip(), 'url': f'https://www.youtube.com/watch?v={vid}',
                    'time': int(dt.timestamp()), 'date': dt.astimezone(TZ8).strftime('%Y-%m-%d'),
                    'thumb': f'https://i.ytimg.com/vi/{vid}/hqdefault.jpg', 'desc': desc[:1500]})
    return out


def gemini_video(item):
    key = os.environ.get('GEMINI_API_KEY')
    if not key:
        raise RuntimeError('GEMINI_API_KEY is not set')
    prompt = PROMPT.replace('__GLOSSARY__', load_glossary()).replace('__TITLE__', item['title']).replace('__DESC__', item.get('desc') or '（無）')
    payload = {
        'contents': [{'parts': [
            # 影片取樣放慢、解析度調低：長影片也不會吃光免費額度，重點靠語音
            {'fileData': {'fileUri': item['url'], 'mimeType': 'video/*'}, 'videoMetadata': {'fps': 0.2}},
            {'text': prompt}]}],
        'generationConfig': {'temperature': 0.3, 'responseMimeType': 'application/json', 'mediaResolution': 'MEDIA_RESOLUTION_LOW'}}
    models = [m for m in [os.environ.get('GEMINI_MODEL'), 'gemini-3.8-flash', 'gemini-3.6-flash', 'gemini-3.5-flash-lite'] if m]
    last = None
    for model in models:
        url = f'https://generativelanguage.googleapis.com/v1beta/models/{model}:generateContent'
        for attempt in range(2):
            try:
                r = post_json(url, payload, headers={'x-goog-api-key': key}, timeout=600)
                d = json.loads(r['candidates'][0]['content']['parts'][0]['text'])
                assert isinstance(d, dict) and d.get('title_zh')
                print(f'  done with {model}')
                return d
            except urllib.error.HTTPError as e:
                last = f'{model} HTTP {e.code}: {e.read().decode("utf-8", "ignore")[:300]}'
                if e.code in (400, 404):
                    break
            except Exception as e:
                last = f'{model} {e!r}'
            time.sleep(20 * (attempt + 1))
        print(f'  {last}')
    raise RuntimeError(f'Gemini failed: {last}')


def apply(entry, d):
    secs = [{'h': str(s.get('h', '')).strip(), 'items': [str(i).strip() for i in (s.get('items') or []) if str(i).strip()]}
            for s in (d.get('sections') or []) if isinstance(s, dict)]
    entry.update({'title_zh': str(d.get('title_zh', '')).strip(), 'summary': str(d.get('summary', '')).strip(),
                  'tag': str(d.get('tag', '其他')).strip() or '其他', 'lead': str(d.get('lead', '')).strip(),
                  'sections': [s for s in secs if s['items']], 'note': str(d.get('note', '')).strip(),
                  'speech': bool(d.get('has_speech', True)), 'status': 'done'})
    entry.pop('error', None)


def load():
    try:
        with open(DATA_JSON, encoding='utf-8') as f:
            return json.load(f)
    except FileNotFoundError:
        return {'updated': '', 'items': []}


def save(data):
    with open(DATA_JSON, 'w', encoding='utf-8') as f:
        json.dump(data, f, ensure_ascii=False, indent=1)
        f.write('\n')
    with open(DATA_JS, 'w', encoding='utf-8') as f:
        f.write('// 由 scripts/video_update.py 自動產生，請勿手動修改\nwindow.SC_VIDEOS = ')
        json.dump(data, f, ensure_ascii=False)
        f.write(';\n')


def fetch_feed():
    """YouTube 的 RSS 偶爾會回 404／500 或空白頁，多試幾次；還是不行就回 None，這輪先跳過。"""
    last = None
    for attempt in range(4):
        try:
            return parse_feed(http_get(FEED))
        except Exception as e:
            last = e
            print(f'  feed attempt {attempt + 1} failed: {e!r}')
            time.sleep(15 * (attempt + 1))
    print(f'::warning::YouTube RSS 暫時抓不到，這輪先跳過：{last!r}')
    return None


def main():
    test = '--test' in sys.argv
    feed = fetch_feed()
    if feed is None:
        if test:
            sys.exit(1)
        return
    print(f'feed: {len(feed)} videos')
    if test:
        if feed:
            print(json.dumps(gemini_video(feed[0]), ensure_ascii=False, indent=1))
        return

    data = load()
    known = {x['id']: x for x in data['items']}
    now = time.time()
    changed = False
    for v in feed:
        if v['id'] in known:
            k = known[v['id']]
            if k.get('title') != v['title']:
                k['title'] = v['title']
                changed = True
            continue
        if now - v['time'] > BACKFILL_DAYS * 86400:  # 太舊的影片不補
            continue
        e = {**v, 'status': 'pending', 'tries': 0}
        e.pop('desc', None)
        data['items'].append(e)
        changed = True
        known[v['id']] = e
        print(f'new: {v["id"]} {v["title"]}')

    descs = {v['id']: v['desc'] for v in feed}
    todo = sorted([x for x in data['items'] if x.get('status') == 'pending' and x.get('tries', 0) < MAX_TRIES], key=lambda x: -x['time'])
    for e in todo[:PER_RUN]:
        print(f'summarize: {e["id"]} {e["title"]}')
        e['tries'] = e.get('tries', 0) + 1
        changed = True
        try:
            apply(e, gemini_video({**e, 'desc': descs.get(e['id'], '')}))
        except Exception as err:
            e['error'] = str(err)[:200]
            print(f'  failed: {err}')

    if not changed:
        print('沒有新影片')
        return
    data['items'] = sorted(data['items'], key=lambda x: -x['time'])[:MAX_ITEMS]
    data['updated'] = datetime.datetime.now(TZ8).strftime('%Y-%m-%d %H:%M')
    save(data)


if __name__ == '__main__':
    main()
