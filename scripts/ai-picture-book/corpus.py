"""Pin Aozora editions. Only 'fetch' needs network access."""
import csv
import hashlib
import io
import json
import re
import sys
import time
import unicodedata
import urllib.request
import zipfile
from collections import defaultdict
from pathlib import Path

HERE = Path(__file__).resolve().parent
MANIFEST = HERE / 'works.jsonl'
CATALOG = 'https://www.aozora.gr.jp/index_pages/list_person_all_extended_utf8.zip'
ROOT = 'https://www.aozora.gr.jp/cards/'
METHOD = 'aozora-events-1'


def digest(data):
    return hashlib.sha256(data).hexdigest()


def normalize(text):
    # Ruby, editorial notes and full-width spaces must not add events.
    text = unicodedata.normalize('NFKC', text)
    text = re.sub(r'《[^》]*》|\[#.*?\]|[｜|\s]', '', text)
    return re.sub(r'(?<=[。」])[(―]*(?:一[九八][〇一二三四五六七八九]{2}|昭和|八、十一、七|'
                  r'[一二三四五六七八九十]+月.{1,6}日)[^。]{0,26}$', '', text)


def body(data):
    with zipfile.ZipFile(io.BytesIO(data)) as z:
        name, = [n for n in z.namelist() if n.endswith('.txt') and not n.startswith('__MACOSX/')]
        text = z.read(name).decode('cp932').replace('\r', '')
    text, end, _ = text.partition('底本：')
    if not end:
        raise ValueError('missing colophon')
    if '【テキスト中に現れる記号について】' in text:
        _, _, text = re.split(r'(?m)^-{20,}$', text, maxsplit=2)
    else:
        text = text.split('\n\n', 1)[1]
    text = normalize(text)
    if re.search('入力者|校正者|青空文庫|テキスト中|底本|初出:', text):
        raise ValueError('unremoved metadata')
    return text


def edition(rows):
    # A second contributor (including any translator) disqualifies the edition.
    r, = rows
    if not (r[10] == r[26] == 'なし' and r[23] == '著者' and 'K913' in r[8]
            and r[9] in ('新字新仮名', '新字旧仮名') and r[47] == 'ShiftJIS'
            and r[45].startswith(ROOT) and r[25] and int(r[25][:4]) <= 1967):
        raise ValueError('ineligible edition ' + r[0])
    return dict(id=r[0], title=r[1].strip(), family=normalize(r[2]),
                author=r[15]+r[16], died=r[25], translator=None, rights='PD-JP',
                workFlag=r[10], personFlag=r[26], role=r[23], ndc=r[8], spelling=r[9],
                card=r[13], edition=r[27:32], input=r[43], proof=r[44],
                url=r[45], updated=r[46], method=METHOD)


def catalog(path):
    groups = defaultdict(list)
    with zipfile.ZipFile(path) as z:
        rows = csv.reader(io.StringIO(z.read(z.namelist()[0]).decode('utf-8-sig')))
        next(rows)
        for r in rows:
            groups[r[0]].append(r)
    return groups


def split(family):
    return 'test' if int(digest(family.encode())[:8], 16) % 8 == 0 else 'train'


def key(s):
    return re.sub(r'[^ぁ-んァ-ヶ一-龥ー]', '', normalize(s))


def check(rows):
    seen = set()
    for r in rows:
        for k in ('id', 'family', 'url', 'sha256', 'textHash'):
            if not r[k] or (k, r[k]) in seen:
                raise ValueError('duplicate ' + k)
            seen.add((k, r[k]))
        if not (r['title'] and r['author'] and r['input'] and r['proof'] and r['edition'][0]
                and r['role'] == '著者' and r['rights'] == 'PD-JP' and not r['translator']
                and r['workFlag'] == r['personFlag'] == 'なし' and int(r['died'][:4]) <= 1967
                and r['method'] == METHOD and 'K913' in r['ndc'] and r['spelling'] in ('新字新仮名', '新字旧仮名')
                and r['split'] == split(r['family'])
                and r['card'].startswith(ROOT) and r['url'].startswith(ROOT)
                and r['card'].endswith('/card' + str(int(r['id'])) + '.html')
                and re.fullmatch(r'[0-9a-f]{64}', r['textHash'])
                and re.fullmatch(r'[0-9a-f]{64}', r['sha256'])):
            raise ValueError('provenance ' + r['id'])


def manifest():
    rows = [json.loads(line) for line in MANIFEST.read_text().splitlines()]
    check(rows)
    return rows


def prepare(cache, fetch=False, rows=None):
    if rows is None:
        rows = manifest()
    if fetch:
        cache.mkdir(parents=True, exist_ok=True)
        if not (cache/'catalog.zip').exists():
            urllib.request.urlretrieve(CATALOG, cache/'catalog.zip')
    groups = catalog(cache/'catalog.zip')
    grams = []
    for row in rows:
        for k, v in edition(groups[row['id']]).items():
            if row[k] != v:
                raise ValueError('review changed catalog entry ' + row['id'] + ' ' + k)
        path = cache / row['url'].split('/')[-1]
        if fetch and not path.exists():
            time.sleep(1)
            urllib.request.urlretrieve(row['url'], path)
        data = path.read_bytes()
        if digest(data) != row['sha256']:
            raise ValueError('edition changed ' + row['id'])
        s = body(data)
        clean = key(s)
        if digest(clean.encode()) != row['textHash']:
            raise ValueError('normalization changed ' + row['id'])
        # Also reject near copies, even where title readings differ.
        g = {clean[i:i+10] for i in range(len(clean)-9)}
        for other in grams:
            if len(g & other) > .45 * min(len(g), len(other)):
                raise ValueError('review similar work ' + row['id'])
        grams.append(g)
        yield row, s


if __name__ == '__main__':
    if sys.argv[1] != 'fetch':
        raise SystemExit('usage: corpus.py fetch CACHE')
    print(sum(1 for _ in prepare(Path(sys.argv[2]), True)), 'verified')
