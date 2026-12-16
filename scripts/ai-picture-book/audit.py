"""Paired audit. No training or browser dependencies, no seed selection."""
import itertools
import json
import re
import statistics
import subprocess
import sys
import unicodedata
from collections import Counter, defaultdict
from pathlib import Path

from corpus import HERE, prepare
from train_book import corpus
from train_events import LINKS, tokenize


ROLES = {'handle', 'share', 'move', 'perform', 'pause', 'talk', 'notice', 'change', 'state'}
LEAD = re.compile('^(?:「そうだ」|「やってみよう」)　|^(?:' + '|'.join(LINKS) + ')、　')


def annotations():
    # One independent reading of each distinct middle page across both runs.
    labels = {}
    for row in (HERE/'middle-pages.tsv').read_text().splitlines():
        role, text = row.split('\t')
        if role not in ROLES or not text or text in labels:
            raise ValueError('invalid or duplicate page annotation: ' + row)
        labels[text] = role
    return labels


def page_key(book, page):
    text = page['line'].replace(book['friend'], 'F').replace('$H', 'H')
    return LEAD.sub('', text).replace('　', '')


def middle(book, labels):
    for page in book['pages'][2:-2]:
        key = page_key(book, page)
        if key not in labels:
            raise ValueError('unclassified middle page: ' + key)
        yield labels[key]


def edits(a, b):
    """Minimum insertions, deletions and substitutions between role paths."""
    row = list(range(len(b) + 1))
    for i, x in enumerate(a, 1):
        prev, row = row, [i]
        for j, y in enumerate(b, 1):
            row.append(min(prev[j] + 1, row[-1] + 1, prev[j-1] + (x != y)))
    return row[-1]


def compare_roles(books):
    labels = annotations()
    paths = [list(middle(b, labels)) for b in books]
    print('classified / middle pages', sum(map(len, paths)), '/', sum(len(b['pages'])-4 for b in books))
    print('role counts', Counter(itertools.chain.from_iterable(paths)))
    # Sensitivity check: drop descriptions, dialogue/reminders and observations.
    for exclude in (set(), {'state', 'talk', 'notice'}):
        runs = [tuple(k for k, _ in itertools.groupby(r for r in path if r not in exclude)) for path in paths]
        print('excluding', sorted(exclude), 'unique / most common', len(set(runs)), max(Counter(runs).values()),
              'mean runs', statistics.mean(map(len, runs)), 'empty', runs.count(()),
              'pairs within two edits', sum(edits(a, b) <= 2 for a, b in itertools.combinations(runs, 2)))
    # Inspect how tightly the last line is coupled to the opening or to the
    # page just before the resolution. Both are proxies, not causal judgments.
    for group in ('opening', 'last middle page'):
        endings = defaultdict(list)
        for book in books:
            key = book['title'] if group == 'opening' else page_key(book, book['pages'][-3])
            endings[key].append(page_key(book, book['pages'][-1]))
        repeated = [v for v in endings.values() if len(v) > 1]
        print(group, 'groups with varied final lines / repeated groups',
              sum(len(set(v)) > 1 for v in repeated), '/', len(repeated))


def normalize(s):
    return re.sub(r'[^ぁ-んァ-ヶ一-龥ー]', '', unicodedata.normalize('NFKC', s))


def legacy():
    for header, *pages in corpus():
        friend = header.split()[-1][1:]
        yield ''.join(p.split(':')[0].replace(' ', '　').replace('$F', friend).replace('$H', 'そら')
                      for p in pages)


def grams(words, n):
    return {words[i:i+n] for i in range(len(words)-n+1)}


def audit(root, texts, sequences):
    lines = subprocess.check_output(['node', HERE/'compare.mjs', '--json', root], text=True)
    runs = [json.loads(line) for line in lines.splitlines()]
    assert [r['seed'] for r in runs] == list(range(1, 65))
    books = [r['book'] for r in runs if r['book']]
    print('accepted', len(books), 'retries', [(r['seed'], r['attempts']) for r in runs if r['attempts'] > 1])
    raw = [''.join(p['line'] for p in b['pages']).replace('$H', 'そら') for b in books]
    normalized = set(map(normalize, texts))
    print('full text hits', sum(s in texts for s in raw), 'normalized', sum(normalize(s) in normalized for s in raw))
    pages = [tuple(normalize(p['line'].replace('$H', 'こども').replace(b['friend'], 'なかま'))
                   for p in b['pages']) for b in books]
    lengths = [len(p['line']) for b in books for p in b['pages']]
    print('lines', len(lengths), min(lengths), max(lengths), 'mean pages', statistics.mean(map(len, pages)))
    print('different exact/normalized', len(set(raw)), len(set(pages)))
    # Containment of normalized character shingles, independent of page breaks.
    shingles = [grams(''.join(book), 12) for book in pages]
    pairs = [len(x & y)/min(len(x), len(y)) for x, y in itertools.combinations(shingles, 2)]
    print('pairs >=50% / >=80% overlap, max', sum(x >= .5 for x in pairs), sum(x >= .8 for x in pairs), round(max(pairs), 3))
    for n in (1, 2, 4, 6):
        windows = Counter(g for b in pages for g in grams(b, n))
        print(n, 'pages, shared windows / all distinct windows, most books sharing',
              sum(i > 1 for i in windows.values()), len(windows), max(windows.values()))
    compare_roles(books)
    if sequences:
        model = json.loads((HERE.parents[1]/'projects/ai-picture-book/story-v4.bin').read_bytes()[4:])
        edges = {tuple(s.split(':')[-1].rstrip('…').replace(' ', '') for s in pages): e[:3]
                 for e in model['edges'] for pages in e[3:]}
        paths = []
        for book in books:
            # Invert only the deliberately restricted surface vocabulary.
            words = tuple(re.sub('^(' + '|'.join(LINKS) + ')、　', '', p['line'])
                          .replace(book['friend'], 'F').replace('$H', 'H').replace('　', '')[:-1]
                          for p in book['pages'][2:-2])
            moves = [edges[w] for i in range(len(words)) for n in (1, 2, 3)
                     if i+n <= len(words) and (w := words[i:i+n]) in edges]
            assert 6 <= len(moves) <= 10 and all(a[1] == b[0] for a, b in zip(moves, moves[1:])), book['title']
            paths.append(moves[0][0] + ''.join(m[1] for m in moves))
        print('unique motif paths', len(set(paths)))
        for n in (2, 4, 6):
            training = set().union(*(grams(s, n) for s in sequences))
            samples = [w for s in paths for w in grams(s, n)]
            print(n, 'motifs seen in train', sum(g in training for g in samples), '/', len(samples))
        print('whole path in train', sum(any(p in seq for seq in sequences) for p in paths))


if __name__ == '__main__':
    cache, old = sys.argv[1:]
    audit(old, set(legacy()), [])
    texts = [s for row, s in prepare(Path(cache)) if row['split'] == 'train']
    audit('.', set(texts), [''.join(e[0] for e in tokenize(s)) for s in texts])
