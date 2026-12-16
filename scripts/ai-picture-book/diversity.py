"""Audit compare.mjs --json runs against the training corpus and each other."""
from collections import Counter
import json
from pathlib import Path
from statistics import median
import sys

import ipadic
import MeCab
import numpy as np
from rapidfuzz import fuzz, process

from library import family, heldout, is_action
from overlap import clean
from stories import references


def predicates(tagger, surface):
    text = surface.replace('$H', ' Ｈ ').replace('$F', ' Ｆ ')
    for row in tagger.parse(text).splitlines()[:-1]:
        f = row.split('\t')[1].split(',')
        if is_action(f):
            yield f[6]


def audit(cache, path, baseline):
    tagger = MeCab.Tagger(ipadic.MECAB_ARGS)
    texts, actions, pairs = [], [], set()
    if baseline:
        for _, tokens, _ in references():
            texts.append(clean(''.join(k for _, k, _ in tokens)))
    else:
        with (cache/'test.jsonl').open() as f:
            holdout = set()
            for line in f:
                topic, theme, _, verbs, _ = json.loads(line)
                if not heldout(topic, theme):
                    raise ValueError('unexpected evaluation split')
                holdout.add(family(verbs))
        for split in ('train', 'refine'):
            a = np.load(cache/f'{split}.npy')
            pairs.update(map(tuple, a[:, 1:3]))
            signatures = set()
            with (cache/f'{split}.jsonl').open() as f:
                for line in f:
                    topic, theme, tokens, verbs, _ = json.loads(line)
                    if heldout(topic, theme):
                        raise ValueError('evaluation family in training')
                    texts.append(clean(''.join(k for _, k, _ in tokens)))
                    if split == 'refine':
                        verbs = list(predicates(tagger, ''.join(w for w, _, _ in tokens)))
                    if len(verbs) >= 3:
                        signatures.add(family(verbs))
                    actions.append(verbs)
            print(split, 'triples shared with holdout', len(signatures & holdout))
    plots = {family(a) for a in actions if len(a) >= 3}
    sequences = set(map(tuple, actions))
    samples = [json.loads(s) for s in path.read_text().splitlines()]
    books = [r['book'] for r in samples if r['book']]
    readings = [clean(b.get('reading') or ''.join(p['line'] for p in b['pages']).replace(b['friend'], '$F'))
                for b in books]
    print(path.name, 'books', len(books), 'titles', len({b['title'] for b in books}),
          'attempts', Counter(r['attempts'] for r in samples))
    # Ratio = twice the LCS length divided by combined length, on a 0–100 scale.
    scores = process.cdist(readings, texts, scorer=fuzz.ratio, workers=4)
    other = process.cdist(readings, readings, scorer=fuzz.ratio)
    np.fill_diagonal(other, 0)
    for name, matrix in [('training', scores), ('other samples', other)]:
        nearest = matrix.max(axis=1)
        print(name, 'median/max', median(nearest), max(nearest), '>=80', sum(nearest >= 80),
              'exact', sum(nearest == 100))
    if not baseline:
        matches = Counter()
        all_actions = []
        for book, row in zip(books, scores):
            verbs = list(predicates(tagger, book['surface']))
            all_actions.append(verbs)
            matches['unseen pair'] += (book['titleId'], book['motif']) not in pairs
            matches['under three actions'] += len(verbs) < 3
            matches['seen triple'] += len(verbs) >= 3 and family(verbs) in plots
            matches['seen sequence'] += tuple(verbs) in sequences
            print(book['title'], round(float(row.max()), 1), 'nearest index', row.argmax(), '/'.join(verbs))
        print(matches, 'distinct action lists', len(set(map(tuple, all_actions))))


if __name__ == '__main__':
    cache, old, new = map(Path, sys.argv[1:])
    audit(cache, old, True)
    audit(cache, new, False)
