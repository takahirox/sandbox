"""Read compare.mjs --json output. Measure reuse before personalization."""
from difflib import SequenceMatcher
import json
import re
import sys

from stories import references


def clean(s):
    return re.sub('[　…。、「」！？]', '', s)


def compare(stream):
    teachers = [clean(''.join(kana for _, kana, _ in tokens)) for _, tokens, _ in references()]
    for line in stream:
        record = json.loads(line)
        book = record['book']
        if not book:
            print(record['seed'], 'failed')
            continue
        text = clean(''.join(p['line'] for p in book['pages']).replace(book['friend'], '$F'))
        # Character order matters. Common particles and inflections count too.
        ratio = max(SequenceMatcher(None, text, s, autojunk=False).ratio() for s in teachers)
        print(record['seed'], book['title'], text in teachers, round(ratio, 3))


if __name__ == '__main__':
    compare(sys.stdin)
