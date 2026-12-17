"""Compare v7 and v8 JSONL replays with all stages of their training data."""
from collections import Counter
import json
from pathlib import Path
from statistics import median
import sys

import numpy as np
from rapidfuzz import fuzz, process

from overlap import clean
from stories import fingerprint


def readings(cache, split, vocab):
    # All four sets share the same plan length, vocabulary and kana fallback.
    return [clean(''.join(vocab[i][1] for i in row[4:] if i >= 4))
            for row in np.load(cache/f'{split}.npy')]


def nearest(samples, references):
    scores = process.cdist(samples, references, scorer=fuzz.ratio, workers=4)
    if samples is references:
        np.fill_diagonal(scores, 0)
    best = scores.max(axis=1)
    return round(float(median(best)), 1), round(float(max(best)), 1)


def report(path, sets):
    records = [json.loads(line) for line in path.read_text().splitlines()]
    books = [r['book'] for r in records if r['book']]
    samples = [clean(b['reading']) for b in books]
    pages = [p['line'] for b in books for p in b['pages']]
    print(path.name, 'completed', len(books), '/', len(records),
          'titles', len({b['title'] for b in books}), 'distinct books', len(set(samples)),
          'attempts', sum(r['attempts'] for r in records))
    print('pages', Counter(len(b['pages']) for b in books), 'turns', Counter(p[-1] for p in pages),
          'median characters', median(map(len, samples)), 'per page', median(len(clean(p)) for p in pages))
    print('nearest median/max', 'other books', nearest(samples, samples))
    for source, texts in sets.items():
        print(source, nearest(samples, texts))


def measure_loss(cache, vocab):
    """Teacher-forced loss of both browser exports on identical rows."""
    import mlx.core as mx
    import mlx.nn as nn
    from train_transformer import Transformer, batches, restore

    reader = Path(__file__).resolve().parents[2]/'projects/ai-picture-book'
    for path in (cache/'story-v7.bin', reader/'story-v8.bin'):
        model = Transformer(len(vocab))
        restore(model, path.read_bytes(), (cache/'vocab.json').read_bytes())
        model.eval()
        for split in ('train', 'literature', 'test'):
            rows = np.load(cache/f'long-{split}.npy')
            total = 0
            for b in batches(rows, np.random.default_rng(96), 32, full=True):
                batch = mx.array(b)
                labels = batch[:, 1:]
                losses = nn.losses.cross_entropy(model(batch[:, :-1]), labels)
                total += float((losses * (labels != 0)).sum())
            print(path.name, split, total / (np.count_nonzero(rows) - len(rows)))


if __name__ == '__main__':
    cache, old, *new = map(Path, sys.argv[1:])
    vocab = json.loads((cache/'vocab.json').read_text())
    measure_loss(cache, vocab)
    sets = {'v7': readings(cache, 'train', vocab) + readings(cache, 'refine', vocab)}
    report(old, sets)
    for split in ('long-train', 'long-literature'):
        sets[split] = readings(cache, split, vocab)
    hashes = {fingerprint(s) for texts in sets.values() for s in texts}
    if hashes != set(np.fromfile(cache/'long-copies', dtype='<u4')):
        raise ValueError('fingerprints disagree with training rows')
    for path in new:
        report(path, sets)
