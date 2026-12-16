"""Build whole-story language modelling examples outside the site."""
import json
import re
import sys
import urllib.request
from collections import Counter
from pathlib import Path

from corpus import HERE, check, digest, manifest, prepare

REVISION = 'd25370316dd77ec0ee4fd9db57bfe57075cf4b90'
SHARD = f'https://huggingface.co/datasets/SimpleStories/SimpleStories-JA/resolve/{REVISION}/data/train-00000-of-00004.parquet'
SHA256 = '54bd792d9442c0bc1471d061bdc2228c889d2e3dd5c9a9fe258cd7791bd8ae1b'
SPECIAL = ['<pad>', '<book>', '<end>', '<untitled>']
TOPICS = set('花 木 森 雲 風 鳥 小鳥 空 月 星 雪 雨 海 波 山 川 池 光 太陽 魚 船 歌 手紙 帽子 りんご 本 時計 虹 種 風船 鈴 パン 貝 影 雪だるま 電車 太鼓 鏡'.split())
LIMIT = 256
HERO = re.compile('男の子|女の子|少年|少女|子ども|子供|太郎|花子|ユウキ|タロウ|ミユキ|さくらちゃん|ゆうた|ケン(?:タ)?|彼女?(?!ら)')
FRIEND = re.compile('うさぎ|ウサギ|くま|クマ|ねこ|ネコ|猫|きつね|キツネ|リス|友達|友だち')
EXCLUDE = re.compile('殺|血|死|戦|銃|刃|殴|蹴|爆|毒|盗|泥棒|裸|誘拐|危険|病|けが|怪我|事故|嘘|いじめ|幽霊|悪魔|怖|恐|地獄|お金|[a-zA-Z0-9]')


def editions():
    rows = manifest() + [json.loads(s) for s in (HERE/'additional-works.jsonl').read_text().splitlines()]
    check(rows)
    return rows


def synthetic(cache, fetch=False):
    import pyarrow.parquet as pq
    path = cache/'ja.parquet'
    if fetch and not path.exists():
        urllib.request.urlretrieve(SHARD, path)
    if digest(path.read_bytes()) != SHA256:
        raise ValueError('unverified SimpleStories shard')
    seen = set()
    for batch in pq.ParquetFile(path).iter_batches(columns=['story']):
        for story in batch.column(0).to_pylist():
            s = re.sub(r'\s+', '', story)
            if not (120 <= len(s) <= 320 and s.endswith('。') and s.count('。') >= 6
                    and s.count('「') == s.count('」') and not EXCLUDE.search(s)
                    and HERO.search(s[:42]) and s not in seen):
                continue
            seen.add(s)
            yield s
            if len(seen) == 36000:
                return


def tokenize(tagger, story):
    # Separate the two roles before morphological analysis.
    text = story.replace('$H', ' 太郎 ').replace('$F', ' 花子 ')
    for row in tagger.parse(text).splitlines()[:-1]:
        word, features = row.split('\t')
        fields = features.split(',')
        if word in ('太郎', '花子'):
            role = '$H' if word == '太郎' else '$F'
            yield (role, role, False)
            continue
        if word in '「」、。！？':
            yield (word, word, word != '「')
            continue
        reading = fields[7] if len(fields) > 7 else word
        kana = ''.join(chr(ord(c)-96) if 'ァ' <= c <= 'ヶ' else c for c in reading)
        if not re.fullmatch('[ぁ-んー]+', kana) or not re.fullmatch('[ぁ-んァ-ヶ一-龥々ー]+', word):
            continue
        join = fields[0] in ('助詞', '助動詞') or fields[1] in ('非自立', '接尾')
        yield (word, kana, join)


def narrative(tagger, text):
    text = HERO.sub(' $H ', text)
    text = FRIEND.sub(' $F ', text)
    return list(tokenize(tagger, text))


def encode(tokens, index, title=None):
    if title is None:
        counts = Counter(w[0] for w in tokens if w[0] in TOPICS and not w[2])
        title = counts.most_common(1)[0][0] if counts else None
    topic = next((index[w] for w in tokens if w[0] == title and w in index and not w[2]), 3)
    row = [1, topic]
    for word in tokens:
        if word in index:
            row.append(index[word])
        else:
            # Preserve rare words as individual kana, including the original spacing.
            row.extend(index[(c, c, bool(j) or word[2])] for j, c in enumerate(word[1]))
    return [*row, 2]


def build(cache):
    import MeCab
    import ipadic
    import numpy as np
    tagger = MeCab.Tagger(ipadic.MECAB_ARGS)
    novels = [s for r, s in prepare(cache, rows=editions()) if r['split'] == 'train']
    stories = list(synthetic(cache))
    print('Aozora / synthetic works and characters', len(novels), sum(map(len, novels)),
          len(stories), sum(map(len, stories)), flush=True)
    books = [narrative(tagger, s) for s in novels + stories]
    counts = Counter(w for book in books for w in book)
    kana = [(c, c, join) for c in 'ー' + ''.join(map(chr, range(ord('ぁ'), ord('ん')+1))) for join in (True, False)]
    vocab = list(dict.fromkeys(SPECIAL + kana + [w for w, _ in counts.most_common()]))[:4096]
    index = {w: i for i, w in enumerate(vocab)}
    rows = []
    for i, book in enumerate(books):
        seq = encode(book, index)
        if i >= len(novels) and len(seq) > LIMIT+1:
            continue
        # Keep literary works isolated even where multiple windows are needed.
        for j in range(0, len(seq)-1, LIMIT):
            chunk = seq[j:j+LIMIT+1]
            rows.append(chunk + [0]*(LIMIT+1-len(chunk)))
    print(len(rows), 'rows', np.count_nonzero(rows), 'tokens')
    np.save(cache/'rows.npy', np.array(rows, dtype=np.int32))
    (cache/'vocab.json').write_text(json.dumps(vocab, ensure_ascii=False, separators=(',', ':')))


# Disambiguate the teacher's readings before tokenization, especially
# counters that IPADIC would otherwise read as independent digits.
READINGS = {
    'お日さま': 'おひさま', 'お空': 'おそら', '二人': 'ふたり', '一冊': 'いっさつ', '一歩': 'いっぽ', '一口': 'ひとくち', '一羽': 'いちわ',
    '一つぶ': 'ひとつぶ', '一回': 'いっかい', '一匹': 'いっぴき', '一本': 'いっぽん',
    '木の下': 'きのした', 'の間': 'のあいだ', '中から': 'なかから',
    '木の実': 'きのみ', '入ろう': 'はいろう', '入れる': 'はいれる',
    '網': 'あみ', '紙': 'かみ', '土': 'つち', 'おだんご': 'おだんご',
    'おやつ': 'おやつ', 'ちくたく': 'ちくたく', 'ぽつん': 'ぽつん',
    '朝ごはん': 'あさごはん', 'お皿': 'おさら', 'お城': 'おしろ', 'お店': 'おみせ',
    'おうち': 'おうち', 'お昼寝': 'おひるね', '足あと': 'あしあと', '引っこし': 'ひっこし',
    '音': 'おと', '声': 'こえ', '日が': 'ひが', 'お弁当': 'おべんとう',
}
READING = re.compile('(' + '|'.join([r'\$[HF]', '手紙', '音楽会', '足音', *READINGS]) + ')')


def teacher_tokens(tagger, text):
    for part in READING.split(text):
        if part in READINGS:
            yield (part, READINGS[part], part.startswith('の'))
        else:
            for i, (word, kana, join) in enumerate(tokenize(tagger, part)):
                # A segment beginning after an override may start with a particle.
                if not i and word in ('と', 'が', 'で', 'も', 'を', 'に', 'の', 'は', 'から', 'へ', 'だけ', 'まで'):
                    join = True
                yield (word, kana, join)


OPTIONAL = set('、 そっと ふと やっと ちょうど ゆっくり 小さな とうとう とても ちゃんと ふわりと'.split())
SYNONYMS = {
    'そっと': 'しずかに', '少し': 'ちょっと', 'やっと': 'ようやく', 'とても': 'とっても',
    'もう一度': 'もういっかい', '小さな': 'ちいさい',
    '大きな': 'おおきい', 'しばらく': 'すこしのあいだ', 'どんどん': 'ぐんぐん',
    'こっち': 'こちら',
    'やがて': 'そのうち', 'ところが': 'でも', 'とうとう': 'ついに',
}


def paraphrase(tokens, rng):
    # Training only. Vary the proportion of present-tense narration,
    # optional modifiers and the way the two protagonists are referred to.
    present = rng.uniform(0, .65)
    i = 0
    while i < len(tokens):
        word, kana, join = tokens[i]
        i += 1
        if word == 'まし' and tokens[i][0] == 'た' and tokens[i+1][0] == '。' and rng.random() < present:
            yield ('ます', 'ます', True)
            i += 1
            continue
        if word in OPTIONAL and not tokens[i][2] and rng.random() < .32:
            continue
        if kana == 'ふたり' and tokens[i][0] in ('は', 'が', 'も', 'で') and rng.random() < .25:
            yield ('$H', '$H', False)
            yield ('と', 'と', True)
            yield ('$F', '$F', False)
            continue
        if not join and word in SYNONYMS and rng.random() < .4:
            word = kana = SYNONYMS[word]
        yield word, kana, join


def fingerprint(kana):
    # FNV-1a over BMP characters, also used by the browser before pagination.
    h = 2166136261
    for c in kana:
        if c not in '　…。、「」！？':
            h = ((h ^ ord(c)) * 16777619) & 0xffffffff
    return h


def references():
    import ipadic
    import MeCab
    tagger = MeCab.Tagger(ipadic.MECAB_ARGS)
    for line in (HERE/'teacher-stories.tsv').read_text().splitlines():
        title, marks, text = line.split('\t')
        tokens = list(teacher_tokens(tagger, text))
        if (not text.startswith('$H') or '$F' not in text or not text.endswith('。')
                or text.count('「') != text.count('」') or EXCLUDE.search(text.replace('$H', '').replace('$F', ''))):
            raise ValueError('invalid teacher example ' + title)
        ends = [i+1 for i, w in enumerate(tokens) if w[0] == '。']
        stops = [ends[int(m)-1] for m in marks.split(',')]
        if not stops or stops != sorted(set(stops)) or stops[-1] >= ends[-1]:
            raise ValueError('invalid parallel reference ' + title)
        yield title, tokens, stops


def target(example, alternate, index, rng):
    # Train continuation after an equivalent prefix in different wording.
    # Marks count full stops in two complete parallel references. They
    # are never part of the model's input, vocabulary or export.
    title, tokens, stops = example
    other, prefix, aligned = alternate
    if title != other or len(stops) != len(aligned):
        raise ValueError('unaligned teacher references')
    start = 0
    if rng.random() < .65:
        i = rng.integers(len(stops))
        context = list(paraphrase(prefix[:aligned[i]], rng))
        continuation = list(paraphrase(tokens[stops[i]:], rng))
        start = len(encode(context, index, title)) - 2
        tokens = context + continuation
    else:
        tokens = list(paraphrase(tokens, rng))
    row = encode(tokens, index, title)
    if row[1] == 3 or len(row) > LIMIT+1 or row[2] != index[('$H', '$H', False)]:
        raise ValueError('invalid teacher tokens ' + title)
    return row + [0]*(LIMIT+1-len(row)), start


if __name__ == '__main__':
    cache = Path(sys.argv[2])
    if sys.argv[1] == 'fetch':
        cache.mkdir(exist_ok=True, parents=True)
        print(sum(1 for _ in prepare(cache, True, editions())), 'verified')
        print(sum(1 for _ in synthetic(cache, True)), 'synthetic stories')
    elif sys.argv[1] == 'build':
        build(cache)
    else:
        raise SystemExit('usage: stories.py fetch|build CACHE')
