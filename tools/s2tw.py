"""簡易 OpenCC s2twp（cn → twp）：最長匹配，三個階段。"""
import os
# OpenCC 字典資料夾（git clone https://github.com/BYVoid/OpenCC 後的 data/dictionary）
D = os.environ.get('OPENCC_DICT', '/tmp/OpenCC/data/dictionary') + '/'

def load(*names):
    d = {}
    for n in names:
        for line in open(D + n + '.txt', encoding='utf-8'):
            if not line.strip() or line.startswith('#'):
                continue
            k, v = line.rstrip('\n').split('\t', 1)
            d.setdefault(k, v.split(' ')[0])
    return d, max(map(len, d))

STAGES = [load('STPhrases', 'STCharacters'), load('TWPhrases'), load('TWVariantsPhrases', 'TWVariants')]

def conv(s):
    for d, mx in STAGES:
        out, i = [], 0
        while i < len(s):
            for L in range(min(mx, len(s) - i), 0, -1):
                if s[i:i + L] in d:
                    out.append(d[s[i:i + L]]); i += L; break
            else:
                out.append(s[i]); i += 1
        s = ''.join(out)
    return s

if __name__ == '__main__':
    print(conv('银河 货运模块 十字军 软件 鼠标 信息 质量 激光 导弹 飞船 运输'))
