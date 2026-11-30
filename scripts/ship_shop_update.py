"""船隻購買／租借地點：從 UEX Corp 公開 API 抓遊戲內船店的價格，
配上 data/ship-meta.json（中文名稱、定位、遊戲 SCU、說明），寫成 data/ship-shop.json。

GitHub Actions 每天跑一次（.github/workflows/ship-shop.yml）。
  python scripts/ship_shop_update.py          正常更新
  python scripts/ship_shop_update.py --test   只抓資料、印統計，不寫檔
"""
import json, sys, time, urllib.request, os, datetime

API = 'https://api.uexcorp.space/2.0/'
ROOT = os.path.join(os.path.dirname(__file__), '..')
OUT = os.path.join(ROOT, 'data', 'ship-shop.json')


def get(path):
    for n in range(4):
        try:
            req = urllib.request.Request(API + path, headers={'User-Agent': 'sc-tw ship shop page (github.com/taksito/sc-tw)'})
            with urllib.request.urlopen(req, timeout=60) as r:
                j = json.load(r)
            if j.get('status') != 'ok':
                raise RuntimeError(f'{path}: {j.get("status")} {j.get("message")}')
            return j['data']
        except Exception as e:
            print('  重試', path, e)
            time.sleep(5 * (n + 1))
    raise SystemExit(f'抓不到 {path}')


# ---- 地點中文（跟語言包譯名一致；英文一律保留，方便在遊戲裡對照）----
PLACE_ZH = {
    'Area 18': '18區', 'Orison': '奧里森', 'Lorville': '羅威爾', 'New Babbage': '新巴貝奇', 'Levski': '列夫斯基',
    'Ruin Station': '廢墟空間站', 'Checkmate Station': '死局空間站', 'Orbituary': '軌道訃聞站',
    'Seraphim Station': '熾天使空間站', 'Everus Harbor': '埃弗勒斯空間站', 'Baijini Point': '拜基尼空間站',
    'Port Tressler': '特雷斯勒空間站', 'Green Imperial Housing Exchange': '六角灣（Grim HEX）',
    'HUR-L1 Green Glade Station': 'HUR-L1 綠色林地站', 'HUR-L2 Faithful Dream Station': 'HUR-L2 堅貞夢想站',
    'ARC-L1 Wide Forest Station': 'ARC-L1 廣袤森林站', 'ARC-L2 Lively Pathway Station': 'ARC-L2 活力小徑站',
    'ARC-L4 Faint Glen Station': 'ARC-L4 黯淡幽谷站', 'CRU-L1 Ambitious Dream Station': 'CRU-L1 雄心偉夢站',
    'MIC-L1 Shallow Frontier Station': 'MIC-L1 淺邊站', 'MIC-L2 Long Forest Station': 'MIC-L2 長林站',
    'MIC-L5 Modern Icarus Station': 'MIC-L5 現代伊卡洛斯站',
}
GATE_ZH = {'Stanton': '斯坦頓', 'Pyro': '派羅', 'Nyx': '尼克斯', 'Terra': '特拉'}
SYS_ZH = {'Stanton': '斯坦頓', 'Pyro': '派羅', 'Nyx': '尼克斯'}
BODY_ZH = {'Hurston': '赫斯頓', 'Crusader': '十字軍', 'ArcCorp': '弧光星', 'MicroTech': '微科星', 'microTech': '微科星',
           'Terminus': '端點星', 'Bloom': '盛放星', 'Monox': '歿氧星', 'Delamar': '德拉瑪', 'Yela': '耶拉'}


def place_zh(en):
    if en in PLACE_ZH:
        return PLACE_ZH[en]
    import re
    m = re.fullmatch(r'(\w+) Gateway \((\w+)\)', en or '')
    if m:  # Pyro Gateway (Stanton) = 斯坦頓星系裡、通往派羅的星門
        return f'{GATE_ZH.get(m.group(1), m.group(1))}星門（{GATE_ZH.get(m.group(2), m.group(2))}）'
    return ''


def terminal(t, kind):
    place = t.get('space_station_name') or t.get('city_name') or t.get('outpost_name') or t.get('moon_name') or t.get('planet_name') or ''
    body = t.get('moon_name') or t.get('planet_name') or t.get('orbit_name') or ''
    if 'Gateway' in body:
        body = ''
    # 商店名稱取「Traveler Rentals - Cargo Center - Seraphim」的第一段
    shop = (t.get('name') or '').split(' - ')[0].strip() or t.get('company_name') or t.get('nickname')
    return {
        'kind': kind, 'shop': shop, 'name': t.get('name'),
        'place': place, 'placeZh': place_zh(place),
        'body': body if body != place else '', 'bodyZh': BODY_ZH.get(body, '') if body != place else '',
        'sys': t.get('star_system_name') or '', 'sysZh': SYS_ZH.get(t.get('star_system_name') or '', ''),
    }


FLAGS = ['cargo', 'mining', 'salvage', 'refinery', 'medical', 'refuel', 'repair', 'exploration', 'scanning', 'science',
         'research', 'datarunner', 'passenger', 'racing', 'stealth', 'bomber', 'interdiction', 'emp', 'qed', 'boarding',
         'carrier', 'military', 'construction', 'tractor_beam', 'starter', 'ground_vehicle', 'docking', 'hangar']


def main(test=False):
    meta = json.load(open(os.path.join(ROOT, 'data', 'ship-meta.json'), encoding='utf-8'))
    by_name = {}
    for u, m in meta.items():  # 同名的多個版本（如 Galaxy 模組）取第一個
        by_name.setdefault(m['en'].lower(), m)

    vehicles = get('vehicles')
    buys = get('vehicles_purchases_prices_all')
    rents = get('vehicles_rentals_prices_all')
    terms = {}
    for kind, typ in (('buy', 'vehicle_buy'), ('rent', 'vehicle_rent')):
        for t in get('terminals?type=' + typ):
            if t.get('is_available_live', 1):
                terms[t['id']] = terminal(t, kind)
    print(f'UEX：{len(vehicles)} 艘、購買 {len(buys)} 筆、租借 {len(rents)} 筆、商店 {len(terms)} 處')

    price = {}
    for kind, rows, field in (('buy', buys, 'price_buy'), ('rent', rents, 'price_rent')):
        for r in rows:
            if r.get(field) and r['id_terminal'] in terms:
                price.setdefault(r['id_vehicle'], {'buy': [], 'rent': []})[kind].append([r['id_terminal'], round(r[field])])

    ships, miss = [], []
    for v in vehicles:
        p = price.get(v['id'], {'buy': [], 'rent': []})
        if v.get('is_concept') and not p['buy'] and not p['rent']:
            continue  # 還沒做出來的概念船
        full = v.get('name_full') or v.get('name') or ''
        m = meta.get(v.get('uuid') or '') or by_name.get(full.lower())
        if not m:
            # 特別版（Best In Show、Carbon Edition…）：找名稱開頭最長的同系列船，中文接上後半段英文
            base = max((n for n in by_name if full.lower().startswith(n + ' ')), key=len, default=None)
            if base:
                m = dict(by_name[base]); m['zh'] = (m.get('zh', '') + ' ' + full[len(base):].strip()).strip()
            else:
                miss.append(full)
                m = {}
        for k in p:
            p[k].sort(key=lambda x: x[1])
        ships.append({
            'id': v['id'],
            'en': v.get('name_full') or v.get('name'),
            'short': v.get('name'),
            'zh': m.get('zh', ''),
            'mfr': v.get('company_name') or m.get('mfr', ''),
            'role': m.get('role', ''), 'roleZh': m.get('roleZh', ''), 'careerZh': m.get('careerZh', ''),
            # SCU：遊戲資料優先；新船遊戲資料還沒有就用 UEX
            'scu': m['scu'] if 'scu' in m else (v.get('scu') or 0),
            'scuMax': m.get('scuMax', 0),
            'crew': v.get('crew') or m.get('crew') or '',
            'pad': v.get('pad_type') or '',
            'tags': [f for f in FLAGS if v.get('is_' + f)],
            'ground': bool(v.get('is_ground_vehicle')) or bool(m.get('ground')),
            'desc': m.get('desc', ''),
            'store': v.get('url_store') or '',
            'buy': p['buy'], 'rent': p['rent'],
        })
    ships.sort(key=lambda s: s['en'].lower())
    used = {t for s in ships for t, _ in s['buy'] + s['rent']}
    out = {
        'updated': datetime.datetime.now(datetime.timezone.utc).strftime('%Y-%m-%d %H:%M UTC'),
        'source': 'UEX Corp (uexcorp.space)',
        'terminals': {str(k): v for k, v in terms.items() if k in used},
        'ships': ships,
    }
    print(f'輸出 {len(ships)} 艘（可購買 {sum(1 for s in ships if s["buy"])}、可租借 {sum(1 for s in ships if s["rent"])}）；'
          f'沒有中文資料 {len(miss)} 艘：{", ".join(map(str, miss[:30]))}')
    if test:
        return
    if not any(s['buy'] for s in ships):
        raise SystemExit('沒有任何購買資料，不覆蓋舊檔')
    old = open(OUT, encoding='utf-8').read() if os.path.exists(OUT) else ''
    new_body = json.dumps({k: v for k, v in out.items() if k != 'updated'}, ensure_ascii=False, separators=(',', ':'))
    if old:
        try:
            o = json.loads(old); o.pop('updated', None)
            if json.dumps(o, ensure_ascii=False, separators=(',', ':')) == new_body:
                print('資料沒變，不更新'); return
        except Exception:
            pass
    with open(OUT, 'w', encoding='utf-8') as f:
        json.dump(out, f, ensure_ascii=False, separators=(',', ':'))
    print('已寫入', OUT)


if __name__ == '__main__':
    main('--test' in sys.argv)
