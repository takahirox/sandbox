"""Train a Japanese next-morpheme GRU from verified Aozora prose (issue #90)."""
import re
import sys
from collections import Counter
from pathlib import Path

from corpus import HERE, digest, prepare

SPECIAL = ['<unk>', '<start>', '<finish>', '<free>']
# Mark recurring participants, so one model can tell the story with any name.
CHILD = '男の子 女の子 男児 少年 少女 子供 子ども こども 彼 彼女 太郎 次郎 花子'.split()
ANIMAL = 'うさぎ 兎 ウサギ くま 熊 ねこ 猫 ネコ きつね 狐 たぬき 狸 犬 いぬ'.split()
SUBJECTS = set('花 木 葉 枝 林 森 雲 風 鳥 小鳥 空 月 星 雪 雨 海 波 山 川 池 水 光 太陽 魚 町 村 道 船 夢 歌 音 声 手紙 帽子 りんご 本 時計 春 夏 秋 冬 庭 家 学校 友だち'.split())


def sentences(tagger, text):
    # Mask names before tokenization. Keep speech and its attribution together.
    text = re.sub(r'[一-龥]{1,3}(?:ちゃん|くん|君)', '$H', text)
    for word in CHILD:
        text = text.replace(word, '$H')
    text = re.sub(r'[?！!]+', '。', text).replace('。」', '」')
    text = re.sub(r'」(?![とっがをには、。])', '」。', text)
    text = text.replace('ゐ', 'い').replace('ゑ', 'え').replace('いふ', 'いう').replace('でせう', 'でしょう')
    for line in text.split('。'):
        if not line:
            continue
        # An artificial separator prevents a name from merging with a particle.
        line = line.replace('$H', ' 太郎 ')
        words = []
        for row in tagger.parse(line).splitlines()[:-1]:
            surface, features = row.split('\t')
            pos, sub, *rest = features.split(',')
            if surface in ANIMAL:
                surface = '$F'
            if surface == '太郎':
                surface = '$H'
            if surface in ('$H', '$F', '、', '「', '」'):
                words.append((surface, surface, False))
                continue
            if pos == '記号':
                continue
            reading = rest[5] if len(rest) >= 6 else surface
            kana = ''.join(chr(ord(c)-96) if 'ァ' <= c <= 'ヶ' else c for c in reading)
            join = pos in ('助詞', '助動詞') or sub in ('非自立', '接尾')
            words.append((surface, kana, join))
        if words:
            yield [*words, ('。', '。', True)]


def encode(books, minimum=6):
    counts = Counter(w for book in books for line in book for w in line)
    tokens = [w for w, n in counts.most_common()
              if n >= minimum and re.fullmatch(r'[ぁ-んー「」、。]+|\$[HF]', w[1])]
    vocab = SPECIAL + tokens
    index = {w: i for i, w in enumerate(vocab)}
    rows = []
    for book in books:
        row = [index['<start>']]
        for i, line in enumerate(book):
            if i == len(book) - 1:
                row.append(index['<finish>'])
            # Predict a focus word, then the sentence itself. A focus is
            # an ordinary token repeated from this sentence, never a passage.
            topic = next((w for w in line if w[0] in SUBJECTS and not w[2] and w in index),
                         next((w for w in line if w[0] in ('$H', '$F') and w in index), '<free>'))
            row.append(index[topic])
            row.extend(index.get(w, 0) for w in line)
        rows.append(row)
    return vocab, rows


def train(cache):
    import ipadic
    import MeCab
    import torch
    from torch.nn import functional as F
    sys.path.insert(0, str(HERE.parent / 'kids-ai-quiz'))
    from train import LanguageModel, export

    torch.manual_seed(90)
    torch.set_num_threads(6)
    tagger = MeCab.Tagger(ipadic.MECAB_ARGS)
    books = [list(sentences(tagger, text)) for row, text in prepare(cache) if row['split'] == 'train']
    vocab, rows = encode(books)
    device = 'mps' if torch.backends.mps.is_available() else 'cpu'
    print(device, len(books), len(vocab), sum(map(len, rows)), sum(row.count(0) for row in rows))
    width = 48
    # Sample contiguous windows within one work, including short tails.
    starts = []
    flat = []
    for row in rows:
        starts.extend(range(len(flat), len(flat) + len(row) - 1))
        flat.extend(row + [0] * width)
    tokens = torch.tensor(flat, device=device)
    starts = torch.tensor(starts)
    model = LanguageModel(len(vocab), embedding=128, hidden=256).to(device)
    optimizer = torch.optim.AdamW(model.parameters(), lr=.004)
    path = HERE.parents[1] / 'projects/ai-picture-book/story-v5.bin'
    allowed = set((HERE / 'reading-vocabulary.txt').read_text().split())
    keep = [i for i, w in enumerate(vocab) if i < len(SPECIAL) or w[0] in allowed]
    for step in range(1, 4001):
        batch = starts[torch.randint(len(starts), (48,))][:, None] + torch.arange(width + 1)
        x = tokens[batch.to(device)]
        logits = model.output(model.gru(F.dropout(model.embedding(x[:, :-1]), .18))[0])
        loss = F.cross_entropy(logits.flatten(0, 1), x[:, 1:].flatten(), ignore_index=0)
        optimizer.zero_grad(set_to_none=True)
        loss.backward()
        torch.nn.utils.clip_grad_norm_(model.parameters(), 1)
        optimizer.step()
        if step % 100 == 0:
            print(step, loss.item(), flush=True)
        if step % 1000 == 0:
            # Keep the recurrent weights and only the input/output rows
            # for the reviewed child-facing vocabulary.
            slim = LanguageModel(len(keep), embedding=128, hidden=256)
            weights = model.state_dict()
            slim.load_state_dict({k: v if k.startswith('gru.') else v[keep]
                                  for k, v in weights.items()})
            export(slim, [vocab[i] for i in keep], path)
            print(path.stat().st_size, digest(path.read_bytes()), flush=True)


if __name__ == '__main__':
    train(Path(sys.argv[1]))
