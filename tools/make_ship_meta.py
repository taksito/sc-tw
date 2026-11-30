"""產生 data/ship-meta.json：每艘船的中文名稱、定位、遊戲內 SCU、說明。

這份是「靜態」資料，改版時手動重新產生一次即可；購買地點與價格由
scripts/ship_shop_update.py（GitHub Actions 每天）另外抓。

用法：
  python3 tools/make_ship_meta.py <scunpacked-data/ships.json> <全繁中版 global.ini>
  - ships.json：https://github.com/StarCitizenWiki/scunpacked-data
  - global.ini：sc-zh-tw-merge 產生的全繁中版（簡體也可以，會用 OpenCC 轉成台灣繁體）
"""
import json, re, sys, os
sys.path.insert(0, os.path.dirname(__file__))
from s2tw import conv

ships_path, ini_path = sys.argv[1], sys.argv[2]
zh = {}
for line in open(ini_path, encoding='utf-8-sig'):
    i = line.find('=')
    if i > 0:
        zh[line[:i].replace(',P', '').lower()] = line[i + 1:].rstrip('\r\n')

CJK = re.compile(r'[一-鿿]')

def look(key):
    v = zh.get(str(key or '').lstrip('@').lower(), '')
    return conv(v) if CJK.search(v) else ''

def zh_only(v):
    """「Light Freight / Medium Fighter 輕型貨運 / 中型戰鬥」→ 只留中文部分"""
    m = CJK.search(v)
    if not m:
        return v
    # 從第一個中文字往回找到英文段落結束的位置
    return v[m.start():].strip()

out = {}
for s in json.load(open(ships_path, encoding='utf-8')):
    if s.get('IsPowerSuit'):
        continue
    cn = s['ClassName']
    if re.search(r'(_PU_AI|_AI_|_Template|_Unmanned|_Wreck|_Derelict|_Hijacked|_Drone|_NoInterior|_Dummy|_Tutorial|_FW22NFZ|_Exec_Military)', cn, re.I):
        continue
    name_zh = look(s.get('NameKey'))
    desc = look(s.get('DescriptionKey'))
    # 說明開頭的「製造商：…／定位：…」另外顯示，這裡拿掉
    desc = re.sub(r'^(製造商|製造商|定位|職業|焦點)[:：][^\\]*\\n', '', desc)
    desc = re.sub(r'^(製造商|定位|職業|焦點)[:：][^\\]*\\n', '', desc)
    desc = desc.replace('\\n', '\n').strip()
    out[s['UUID']] = {
        'cls': cn,
        'en': s['Name'],
        'zh': name_zh,
        'mfr': s['Manufacturer']['Name'],
        'role': s.get('Role', ''),
        'roleZh': zh_only(look(s.get('RoleKey'))),
        'career': s.get('Career', ''),
        'careerZh': zh_only(look(s.get('CareerKey'))),
        'scu': s.get('Cargo') or 0,
        'crew': s.get('Crew') or 1,
        'size': s.get('Size') or 0,
        'ground': not s.get('IsSpaceship'),
        'desc': desc[:400],
    }
# 同名但貨艙不同的版本（例如 Galaxy 換裝貨運模組 720 SCU）：記下最大值
mx = {}
for m in out.values():
    mx[m['en']] = max(mx.get(m['en'], 0), m['scu'])
for m in out.values():
    if mx[m['en']] > m['scu']:
        m['scuMax'] = mx[m['en']]
dst = os.path.join(os.path.dirname(__file__), '..', 'data', 'ship-meta.json')
json.dump(out, open(dst, 'w', encoding='utf-8'), ensure_ascii=False, separators=(',', ':'))
print(len(out), 'ships →', dst)
