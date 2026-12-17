"""Build the v7 corpus offline. Only the vocabulary and fingerprints ship."""
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from hashlib import sha256
from pathlib import Path
import json
import re
import sys
import urllib.request
import zlib

from stories import EXCLUDE, HERO, LIMIT, SHA256, SHARD, SPECIAL, TOPICS, encode, fingerprint

HASHES = [SHA256, '5cbf763a7e9eb7d16635965a67dc068b4701974fc51005ab380619b926ac0dbd',
          '08718c3cc8879bffcbcc79455415df69d91e71eab15c9d3c32953aa7e854cfe9',
          '451b79dca66acc5db1086788b2935956a132b1a4ab1610a737eb6bf3db8e7ac1']
# Avoid role collisions, explicit name introductions, adult material and stock lessons.
REJECT = re.compile('名前|という名|と呼ばれ|ちゃん|くん|君は|結婚|恋|酒|怖|暗殺|墓|怪物|怪獣|おばけ|お化け|襲|逃げ|泣き叫|悪者|武器|剣|海賊|敵|奴隷|罰|怒鳴|虐|痛|地震|火事|消えてしま|大切さ|学びま|教訓|友情|絆|責任|正義|良心|成功|成長|感謝の気持ち|心が温か|心が暖か|心に刻|心に残|忘れない|忘れません|忘れること|幸せに暮らし|[『』【】（）]')
COMPANION = re.compile('(?:友達|友だち|ともだち)(?=と|は|も|が(?!いな|ほし|欲|でき)|に(?!な|し)|を(?:呼|誘))'
                       '|ウサギ|うさぎ|クマ|くま(?=は|が|と|の|に|を)|ネコ|ねこ|猫|きつね|キツネ|リス(?!マス)')
GENERIC = set('言う 思う する なる いる ある くれる やる できる くる いく 話す 聞く 感じる 考える しまう 見る 笑う 答える いう'.split())
NONSPECIFIC = set('一緒 友達 友だち ともだち 心 日 時 中 前 後 気持ち みんな 今日 明日 今 これ それ そこ 何 自分 こと もの 夢 気 人 力 私 僕 楽しみ 子供 子供たち 世界 場所 大好き 不思議 みんな 方 笑顔 声 大切'.split())
READINGS = {'二人': 'ふたり', '一人': 'ひとり', '一緒': 'いっしょ', '音': 'おと', '空': 'そら',
            '森': 'もり', '家': 'いえ', '星': 'ほし', '魚': 'さかな', '日': 'ひ', '種': 'たね',
            '木': 'き', '光': 'ひかり', '月': 'つき', '町': 'まち', '一つ': 'ひとつ', '海': 'うみ',
            '中': 'なか', '時': 'とき', '手': 'て', '鳥': 'とり', '水': 'みず', '風': 'かぜ'}
ROLE = {'Ｈ': '$H', 'Ｆ': '$F'}


def normalize(s):
    s = s.replace('彼ら', 'みんな').replace('彼女たち', 'みんな')
    s = HERO.sub(' Ｈ ', s)
    s = re.sub('(?:友達|友だち|ともだち)(?:たち|達)', 'みんな', s)
    return COMPANION.sub(' Ｆ ', s)


def is_action(f):
    return ((f[0] == '動詞' and f[1] == '自立' or f[1] == 'サ変接続')
            and f[6] not in GENERIC and f[6] != '*')


def analyze(tagger, s, limit=LIMIT):
    tokens, actions, nouns = [], [], []
    for row in tagger.parse(s).splitlines()[:-1]:
        word, features = row.split('\t')
        f = features.split(',')
        if word in ROLE:
            word = ROLE[word]
            tokens.append((word, word, False))
        elif word in '「」、。！？':
            tokens.append((word, word, word != '「'))
        else:
            if f[2] == '人名':
                return None
            reading = f[7] if len(f) > 7 else word
            kana = ''.join(chr(ord(c)-96) if 'ァ' <= c <= 'ヶ' else c for c in reading)
            join = f[0] in ('助詞', '助動詞') or f[1] in ('非自立', '接尾')
            if not join and f[0] == '名詞':
                kana = READINGS.get(word, kana)
            if not re.fullmatch('[ぁ-んー]+', kana) or not re.fullmatch('[ぁ-んァ-ヶ一-龥々ー]+', word):
                return None
            if is_action(f):
                actions.append(f[6])
            if f[1] == '一般' and f[0] == '名詞' and word not in NONSPECIFIC:
                nouns.append((len(tokens), word))
            tokens.append((word, kana, join))
    if len(actions) < 3 or len(tokens) > limit-5:
        return None
    return tokens, actions, nouns


def verified_shard(cache, i):
    import pyarrow.parquet as pq
    path = cache / ('ja' + (str(i) if i else '') + '.parquet')
    if not path.exists():
        urllib.request.urlretrieve(SHARD.replace('00000', f'{i:05}'), path)
    if sha256(path.read_bytes()).hexdigest() != HASHES[i]:
        raise ValueError('unverified shard')
    return pq.ParquetFile(path)


def shard(args):
    import ipadic
    import MeCab
    cache, i = args
    tagger = MeCab.Tagger(ipadic.MECAB_ARGS)
    n = 0
    with (cache/f'candidates{i}').open('w') as out:
        for batch in verified_shard(cache, i).iter_batches(columns=['story', 'topic', 'theme']):
            for raw, topic, theme in zip(*(c.to_pylist() for c in batch.columns)):
                s = re.sub(r'\s+', '', raw)
                if not (128 <= len(s) <= 265 and s.endswith('。') and 6 <= s.count('。') <= 16
                        and 1 <= s.count('「') == s.count('」') <= 6 and HERO.search(s[:48])
                        and not EXCLUDE.search(s) and not REJECT.search(s)):
                    continue
                s = normalize(s)
                if not 2 <= s.count(' Ｈ ') <= 9 or 'Ｈ と Ｈ' in s or 'Ｈ は Ｈ' in s:
                    continue
                result = analyze(tagger, s)
                if not result:
                    continue
                tokens, actions, nouns = result
                if not any(w in TOPICS and not join for w, _, join in tokens):
                    continue
                print(json.dumps([topic, theme, tokens, actions, nouns], ensure_ascii=False), file=out)
                n += 1
    print('candidates', i, n, flush=True)


def grams(text):
    return {zlib.crc32(text[i:i+6].encode()) for i in range(len(text)-5)}


def family(actions):
    # Ordered opening, pivot and resolution, ignoring names and props.
    return actions[0], actions[len(actions)//2], actions[-1]


class Unique:
    def __init__(self):
        self.plots = set()
        self.buckets = defaultdict(list)
        self.rejected = Counter()

    def accept(self, text, actions):
        plot = family(actions)
        g = grams(text)
        # Bottom-k candidates followed by actual shingle containment.
        minima = sorted(g)[:16]
        keys = list(zip(minima, minima[1:], minima[2:]))
        for other in {s for k in keys for s in self.buckets[k]}:
            h = grams(other)
            if len(g & h) >= .55 * min(len(g), len(h)):
                self.rejected['wording'] += 1
                return False
        if plot in self.plots:
            self.rejected['plot'] += 1
            return False
        for k in keys:
            self.buckets[k].append(text)
        self.plots.add(plot)
        return True


def heldout(topic, theme):
    return sha256(json.dumps([topic, theme]).encode()).digest()[0] < 10


def collect(cache):
    counts = Counter()
    unique = Unique()
    with (cache/'train').open('w') as train, (cache/'test').open('w') as test:
        for i in range(len(HASHES)):
            with (cache/f'candidates{i}').open() as f:
                for line in f:
                    topic, theme, tokens, actions, _ = json.loads(line)
                    if 'という' in ''.join(w for w, _, _ in tokens):
                        unique.rejected['introduction'] += 1
                        continue
                    text = ''.join(k for _, k, _ in tokens if k not in '「」、。！？')
                    if not unique.accept(text, actions):
                        continue
                    if heldout(topic, theme):
                        test.write(line)
                    else:
                        train.write(line)
                        counts.update(map(tuple, tokens))
    print('removed', unique.rejected, flush=True)
    kana = [(c, c, j) for c in 'ー'+''.join(map(chr, range(ord('ぁ'), ord('ん')+1))) for j in (True, False)]
    vocab = list(dict.fromkeys(SPECIAL + kana + [w for w, _ in counts.most_common()]))[:5120]
    (cache/'vocab.json').write_text(json.dumps(vocab, ensure_ascii=False, separators=(',', ':')))


def plan(tokens, nouns, index):
    # Supervise a two-word plan. Choose a concrete motif from later in the
    # story, preferring a recurring noun, and predict it from the topic.
    seq = encode(tokens, index)
    title = next((w for w in tokens if index.get(w) == seq[1]), None)
    options = [tokens[i] for i, _ in nouns if i >= len(tokens)//3
               and tokens[i] != title and tokens[i] in index]
    motif = index[Counter(options).most_common(1)[0][0]] if options else 3
    friend = index[('$F', '$F', False)]
    return [*seq[:2], motif, friend if friend in seq else 3, *seq[2:]]


def build(cache):
    import numpy as np
    vocab = json.loads((cache/'vocab.json').read_text())
    index = {tuple(w): i for i, w in enumerate(vocab) if i >= 4}
    for split in ('train', 'test'):
        rows, hashes = [], []
        titles, motifs, pairs = Counter(), Counter(), Counter()
        with (cache/split).open() as f, (cache/(split+'.jsonl')).open('w') as out:
            for line in f:
                topic, theme, tokens, actions, nouns = json.loads(line)
                row = plan(list(map(tuple, tokens)), nouns, index)
                if len(row) > LIMIT+1 or row[1] == 3:
                    continue
                titles[vocab[row[1]][0]] += 1
                motifs[row[2]] += 1
                pairs[tuple(row[1:3])] += 1
                hashes.append(fingerprint(''.join(w[1] for w in tokens)))
                rows.append(row + [0]*(LIMIT+1-len(row)))
                out.write(line)
        a = np.array(rows, dtype=np.int32)
        print(split, len(rows), np.count_nonzero(a), 'motifs', len(motifs), 'pairs', len(pairs),
              'companion', sum(a[:, 3] != 3), titles, flush=True)
        np.save(cache/(split+'.npy'), a)
        if split == 'train':
            np.asarray(hashes, dtype='<u4').tofile(cache/'copies')


def refine(cache):
    """Additional examples must support an opening with the child's name."""
    import numpy as np
    vocab = json.loads((cache/'vocab.json').read_text())
    index = {tuple(w): i for i, w in enumerate(vocab) if i >= 4}
    rows, hashes = [], []
    with (cache/'train.jsonl').open() as f, (cache/'refine.jsonl').open('w') as out:
        for line in f:
            topic, theme, tokens, actions, nouns = json.loads(line)
            tokens = list(map(tuple, tokens))
            start = tokens.index(('$H', '$H', False))
            if start > 18 or tokens[start+1][0] not in ('は', 'が', 'の', 'と'):
                continue
            # Keep a complete subject and predicate when dropping the scene setter.
            tokens = tokens[start:]
            text = ''.join(w for w, _, _ in tokens)
            if (re.match(r'\$H[はが]、?(?:いま|いた|住ん|すん|その|それ|そこ|あの|ある日、\$H)', text)
                    or ('$F' in text and '$F' not in text[:len(text)*2//3])
                    or re.search(r'新しい\$F|たくさんの\$F|\$Fができ|\$Fを作|\$Hが二人|\$Fと\$F', text)
                    or text.count('「') != text.count('」') or text.count('。') < 6
                    or not 2 <= text.count('$H') <= 7
                    or re.search(r'\$[HF]たち|\$Fに(な|し)|\$Fを(作|つく)|\$Fが(欲|ほし)|\$Fの\$|\$Hの\$H|\$Hと\$H|という|みんなの心|心が|気づ|気付|人生|大切なこと|学ん|学び|感じ|思い出にな|知りました|教えてくれました|でしょうか|冒険の始まり', text)
                    or not re.search('すると|ある日|でも|しかし|そこで|ところが|突然|その時|やがて|どうし|なぜ|ついに|とうとう|ようやく|やっと', text)):
                continue
            nouns = [(i-start, w) for i, w in nouns if i >= start]
            # Reward an actual noun that carries across the midpoint.
            early = {w for i, w in nouns if i < len(tokens)*.50}
            late = {w for i, w in nouns if i >= len(tokens)*.60}
            if not early & late:
                continue
            row = plan(tokens, nouns, index)
            if row[1] == 3 or len(row) < 94:
                continue
            hashes.append(fingerprint(''.join(k for _, k, _ in tokens)))
            rows.append(row + [0]*(LIMIT+1-len(row)))
            print(json.dumps([topic, theme, tokens, actions, nouns], ensure_ascii=False), file=out)
    print('refine', len(rows), 'with companion', sum(r[3] != 3 for r in rows))
    np.save(cache/'refine.npy', np.array(rows, dtype=np.int32))
    np.asarray(hashes, dtype='<u4').tofile(cache/'refine-copies')


if __name__ == '__main__':
    if len(sys.argv) != 3 or sys.argv[1] != 'prepare':
        raise SystemExit('usage: library.py prepare CACHE')
    cache = Path(sys.argv[2])
    cache.mkdir(parents=True, exist_ok=True)
    with ProcessPoolExecutor(4) as pool:
        list(pool.map(shard, [(cache, i) for i in range(len(HASHES))]))
    collect(cache)
    build(cache)
    refine(cache)
