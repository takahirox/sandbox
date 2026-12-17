"""Prepare v8 adaptation data. Keep v7's vocabulary and split policy."""
from collections import Counter, defaultdict
from concurrent.futures import ProcessPoolExecutor
from hashlib import sha256
from pathlib import Path
import json
import re
import struct
import sys

from library import HASHES, REJECT, Unique, analyze, heldout, normalize, plan, verified_shard
from corpus import prepare
from stories import EXCLUDE, HERO, TOPICS, editions, encode, fingerprint, tokenize

CONTEXT = 448
COLLISION = re.compile(r'\$[HF][のとや]\$H|\$F[との]\$F|\$Hが二人|新しい\$F|たくさんの\$F|\$Fができ|\$Fに(?:な|し)|\$Fを(?:作|つく)|\$[HF]たち')


def candidates(args):
    import ipadic
    import MeCab
    cache, i = args
    tagger = MeCab.Tagger(ipadic.MECAB_ARGS)
    count = 0
    with (cache/f'long{i}').open('w') as out:
        for batch in verified_shard(cache, i).iter_batches(columns=['story', 'topic', 'theme']):
            for raw, topic, theme in zip(*(c.to_pylist() for c in batch.columns)):
                s = re.sub(r'\s+', '', raw)
                if not (330 <= len(s) <= 680 and s.endswith('。') and s.count('。') >= 13
                        and 1 <= s.count('「') == s.count('」') <= 12 and HERO.search(s[:55])
                        and not EXCLUDE.search(s) and not REJECT.search(s) and 'という' not in s):
                    continue
                result = analyze(tagger, normalize(s), CONTEXT)
                if not result:
                    continue
                tokens, actions, nouns = result
                if not any(w in TOPICS and not join for w, _, join in tokens):
                    continue
                text = ''.join(w for w, _, _ in tokens)
                if not 3 <= text.count('$H') <= 18 or COLLISION.search(text):
                    continue
                print(json.dumps([topic, theme, tokens, actions, nouns], ensure_ascii=False), file=out)
                count += 1
    print(i, count, flush=True)


def synthetic(cache, index):
    unique = Unique()
    for i in range(len(HASHES)):
        with (cache/f'long{i}').open() as f:
            for line in f:
                topic, theme, tokens, actions, nouns = json.loads(line)
                tokens = list(map(tuple, tokens))
                # Start with the personalized subject where possible. Keep
                # the setting if trimming would strand dialogue or a verb.
                start = tokens.index(('$H', '$H', False))
                following = ''.join(w for w, _, _ in tokens[start+1:start+6])
                if (tokens[start+1][0] in ('は', 'が', 'の', 'と')
                        and not any(w == '「' for w, _, _ in tokens[:start])
                        and not re.match('(?:は|が)、?(?:いま|いた|住ん|すん|その|それ|そこ|あの)', following)):
                    tokens = tokens[start:]
                    nouns = [(i-start, w) for i, w in nouns if i >= start]
                if tokens[0][0] == '$H' and tokens[1][0] not in ('は', 'が'):
                    continue
                if re.search(r'の\$H(?:が|は)|\$Hの[^。、]{1,4}(?:くん|ちゃん)|\$Hが一人|\$Hは\$H', ''.join(w for w, _, _ in tokens)):
                    continue
                row = plan(tokens, nouns, index)
                if row[1] == 3 or not 218 <= len(row) <= CONTEXT+1:
                    continue
                reading = ''.join(k for _, k, _ in tokens)
                if not unique.accept(re.sub('[「」、。！？]', '', reading), actions):
                    continue
                yield ('test' if heldout(topic, theme) else 'train'), row, reading
    print('removed', unique.rejected)


# The original edition check already restricts both manifests to K913.
# Prefer contemporary kana. Discard a whole passage on a content hit.
DISTURBING = re.compile('殺|血|死|戦争|銃|殴|毒|泥棒|裸|誘拐|怪我|幽霊|悪魔|地獄|酒|墓|奴隷|虐|自害|乞食|気違|めくら|人殺し')


def passages(tokens, index):
    """Partition one work at sentence boundaries. Never teach a false ending."""
    passage = []
    size = 0
    sentence = []
    quoted = False
    for token in tokens:
        sentence.append(token)
        if token[0] == '「':
            quoted = True
        elif token[0] == '」':
            quoted = False
        if quoted or token[0] not in ('。', '」'):
            continue
        length = len(encode(sentence, index)) - 3
        if size + length > CONTEXT-4:
            if passage:
                yield passage, False
            passage, size = [], 0
        if length <= CONTEXT-4:
            passage.extend(sentence)
            size += length
        sentence = []
    if passage:
        yield passage, not sentence


def literature(cache, index):
    import MeCab
    import ipadic
    tagger = MeCab.Tagger(ipadic.MECAB_ARGS)
    counts = Counter()
    for meta, text in prepare(cache, fetch=True, rows=editions()):
        if meta['split'] != 'train' or meta['spelling'] != '新字新仮名':
            continue
        text = text.replace('!', '！').replace('?', '？')
        for words, final in passages(tokenize(tagger, text), index):
            if len(words) < 32 or DISTURBING.search(''.join(w for w, _, _ in words)):
                continue
            # An untitled prefix distinguishes unpersonalized literary prose.
            seq = encode(words, index)[2:]
            row = [1, 3, 3, 3] + (seq if final else seq[:-1])
            counts[meta['id']] += 1
            yield 'literature', row, ''.join(k for _, k, _ in words)
    print(len(counts), 'works')
    (cache/'editions.json').write_text(json.dumps(counts, sort_keys=True, indent=2) + '\n')


def checkpoint(cache):
    base = (cache/'story-v7.bin').read_bytes()
    if sha256(base).hexdigest() != 'dc3834d045c30602e4654252d64ceb47df15433362244dd4a013a1637f84c379':
        raise ValueError('unexpected v7 checkpoint')
    return base


def build(cache):
    import numpy as np
    base = checkpoint(cache)
    length, = struct.unpack_from('<I', base, 4)
    vocab = base[12:12+length]
    (cache/'vocab.json').write_bytes(vocab)
    index = {tuple(w): i for i, w in enumerate(json.loads(vocab)) if i >= 4}
    count, = struct.unpack_from('<I', base, 12+length)
    hashes = set(np.frombuffer(base, '<u4', count, 16+length))
    rows = defaultdict(list)
    for source in (synthetic, literature):
        for split, row, reading in source(cache, index):
            if split != 'test':
                hashes.add(fingerprint(reading))
            rows[split].append(row + [0]*(CONTEXT+1-len(row)))
    for split in ('train', 'literature', 'test'):
        a = np.array(rows[split], dtype=np.int32)
        print(split, len(a), 'targets', np.count_nonzero(a)-len(a), 'endings', np.sum(a == 2))
        np.save(cache/f'long-{split}.npy', a)
    np.array(sorted(hashes), dtype='<u4').tofile(cache/'long-copies')


if __name__ == '__main__':
    cache = Path(sys.argv[1])
    with ProcessPoolExecutor(4) as pool:
        list(pool.map(candidates, [(cache, i) for i in range(len(HASHES))]))
    build(cache)
