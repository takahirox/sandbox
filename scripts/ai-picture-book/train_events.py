"""Historical v4. Fit a variable-order story model to intact Japanese works, one sequence each."""
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

from corpus import HERE, digest, prepare

# A semantic tokenizer, never a source of display text. Include historical spellings.
MOTIFS = dict(x.split(':') for x in """花:花|はなびら|ばらの|たんぽぽ|すみれ
実:りんご|林檎|みかん|柿|果物|くだもの|実が|実を|実の|木の実
音:歌|うた[をがっい]|音|声|唄|笛|鈴|鳴[いりるくき]|鐘
雨:雨|あめが|あめの|しずく|水たまり|水溜
風:風|かぜ|吹[きくい]
空:空|雲|くもが|青ぞら
光:光|ひかり|照[らりるっ]|日さま|太陽|お日|灯|あかり
星:星|ほし[がをにの]|銀河
月:お月|月[が夜を]|月光|月明|三日月
鳥:鳥|すずめ|からす|ひばり|つばめ|小とり
木:木|樹|枝|葉|森|林
海:海|波|浜|うみ[がへのに]|岸
船:船|舟|ふね
町:町|街|家|村|店
手:手紙|たより|便り|郵便|葉書|はがき|紙|書[いきく]
雪:雪|ゆきが|氷|こおり
水:水|川|池|流れ|泉
種:種|たね|芽|根|植[えゑ]
道:道|みち[をが]|歩[くいき]|あるい[てた]
夢:夢|ねむ|眠|寝|布団|ふとん""".split())
ACTIONS = {
    '贈る': 'くれ|あげま|やりま|渡し|贈|もら|与[えへ]|貰|呉れ',
    '作る': '作|造|つく[りるっつ]|書[きくい]|描|拵|建て',
    '待つ': '待|ま(?:つと|って|ちま)|しばらく|やがて|暫く',
    '聞く': '聞|聴|き[くきい]ま|きこ|尋|たずね|たづね',
    '見る': '見|眺|のぞ|気がつ|み[てまえ]|さが[すし]',
    '行く': '行[きくっつ]|来[たてる]|歩|走|帰|かへ[るりつ]|いきま|ゆきま|いって|飛',
    '言う': '言|云|話|い(?:うと|って|つて|ひま|いま)|申|「',
    '変化': 'なりま|な[っつ]た|変|動|出[てた]|始|生れ',
}
LINKS = ['それから', 'すると', 'やがて', 'そして', 'そのとき', 'ふと', 'まもなく', 'そこで', 'やっと']
TOKEN = re.compile('|'.join('(?P<%s>%s)' % p for p in MOTIFS.items()))


def tokenize(text):
    # Collapse repeated references within a scene. Keep the last predicate
    # before the next scene as the move out of it.
    events = []
    for sentence in re.split('[。！？!?]', text):
        speech = int('「' in sentence or '」' in sentence)
        action = next((a for a, pattern in ACTIONS.items() if re.search(pattern, sentence)), '')
        link = next((w for w in LINKS if sentence.startswith(w)), '')
        for m in TOKEN.finditer(sentence):
            if not events or events[-1][0] != m.lastgroup:
                events.append([m.lastgroup, '', 0, ''])
        if events:
            node = events[-1]
            node[1] = action or node[1]
            node[2] |= speech
            node[3] = link or node[3]
    return events


def fit(stories, texts):
    # Keep only grammatical choices that can be safely paired with a new
    # utterance. Map modern/old and kanji forms to a single polite reading.
    counts = defaultdict(Counter)
    for text in texts:
        for tag in re.findall('」(と、?|)', text):
            counts['particle'][tag] += 1
        for word, forms in [('いいました', '言いました|いいました|いひました|云ひました'),
                            ('おもいました', '思いました|思ひました'),
                            ('かんがえました', '考えました|考へました'),
                            ('つぶやきました', '呟きました|つぶやきました')]:
            counts['report'][word] += len(re.findall(forms, text))
    for story in stories:
        counts['start'][story[0][0]] += 1
        counts['end'][story[-1][0]] += 1
        counts['length'][max(6, min(10, round(math.log2(len(story))*1.75)))] += 1
        prev = '^'
        last = '^'
        for i, ((a, act, quote, link), (b, *_)) in enumerate(zip(story, story[1:])):
            phase = str(3*i // (len(story)-1))
            counts['*'][b] += 1
            counts[a][b] += 1
            counts[prev+a][b] += 1
            counts[phase+a][b] += 1
            counts['q'+a][quote] += 1
            counts['l'+phase][link] += 1
            if act:
                counts['a'+last][act] += 1
                counts['v'+a+b][act] += 1
                last = act
            prev = a
    return counts


def probability(counts, context, word, prior, strength):
    row = counts.get(context, {})
    return (row.get(word, 0) + strength*prior)/(sum(row.values()) + strength)


def evaluate(counts, test):
    losses = [0., 0., 0., 0.]
    n = 0
    for story in test:
        prev = '^'
        for i, (a, *_) in enumerate(story[:-1]):
            b = story[i+1][0]
            uni = probability(counts, '*', b, 1/len(MOTIFS), 1)
            bi = probability(counts, a, b, uni, 8)
            phase = probability(counts, str(3*i//(len(story)-1))+a, b, bi, 16)
            tri = probability(counts, prev+a, b, phase, 12)
            for j, p in enumerate([uni, bi, tri, .75*bi + .25*tri]):
                losses[j] -= math.log2(p)
            n += 1
            prev = a
    print('held-out transitions', n, 'bits per next motif (uni/bi/context/blend)', [round(x/n, 4) for x in losses])


def lines(name):
    for line in (HERE / name).read_text().splitlines():
        if line and not line.startswith('#'):
            yield line


def lexicon(counts, train_ids):
    # Source labels stay offline. Never export source titles, IDs, texts or paths.
    goals, edges = [], []
    for line in lines('wishes.txt'):
        source, pair, title, settings, text = line.split(' ', 4)
        if source not in train_ids or len(text.split('/')) != 5 or 'H' not in text.split('/')[0]:
            raise ValueError('unverified source or invalid goal ' + source)
        scene, _, excluded = settings.partition('!')
        place, *rules = scene.split('/')
        if len(rules) > 2:
            raise ValueError('invalid scene requirements ' + source)
        if excluded:
            rules = [rules[0] if rules else place, rules[1] if len(rules) > 1 else None, excluded.split(',')]
        goals.append([pair, title, place, text.split('/'), *rules])
    for line in lines('events.txt'):
        key, text = line.split(' ', 1)
        a, b, act = key[0], key[1], key[2:]
        if act not in ACTIONS or a == b or not counts.get(a, {}).get(b):
            raise ValueError('unobserved or unsupported transition ' + key)
        versions = [v.split('/') for v in text.split('|')]
        if len(versions) != (2 if a == '種' else 1) or any(len(v) != len(versions[0]) for v in versions):
            raise ValueError('invalid sprout alternative ' + key)
        edges.append([a, b, act, *versions])
    return goals, edges


def train(cache):
    works = list(prepare(cache))
    train_ids = {row['id'] for row, _ in works if row['split'] == 'train'}
    train, test = [], []
    for row, text in works:
        story = tokenize(text)
        if len(story) < 2:
            raise ValueError('no transition in ' + row['id'])
        (train if row['id'] in train_ids else test).append(story)
    counts = fit(train, [s for row, s in works if row['id'] in train_ids])
    evaluate(counts, test)
    goals, edges = lexicon(counts, train_ids)
    print(len(train), 'train', len(test), 'test', sum(map(len, train)), 'tokens',
          sum(map(len, counts.values())), 'nonzero counts', len(goals), 'goals', len(edges), 'edges')
    data = dict(counts=counts, goals=goals, edges=edges)
    return b'PB04' + json.dumps(data, separators=(',', ':'), ensure_ascii=False).encode()


if __name__ == '__main__':
    model = train(Path(sys.argv[1]))
    print(len(model), digest(model))
    (HERE.parents[1]/'projects/ai-picture-book/story-v4.bin').write_bytes(model)
