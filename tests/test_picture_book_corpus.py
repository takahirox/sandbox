"""Fast, offline regression checks. Full source verification runs at training time."""
import io
import itertools
import json
from pathlib import Path
import sys
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts/ai-picture-book'))
from audit import annotations, edits, middle
from corpus import body, check, edition, key, manifest, split
from train_events import fit, lexicon, tokenize
sys.path.pop(0)


class StoryCorpus(unittest.TestCase):
    def test_audit_classifies_complete_pages_and_rejects_unknowns(self):
        labels = annotations()
        lines = [
            'ねこの　うたに　つきが　あわせて　はずみます。',
            'めは　ちょっぴり　のびて　また　ちぢみます。',
            '「みて」　われめに　たねが　はさまっています。',
            'そして、　きが　りょうてを　ひろげて　こまっています。',
            '「あひるに　ぴったりの　とけいって　なんだろう」　$Hが　いいました。',
            'とりと　いっしょに　みなとで　まつと…',
        ]
        book = dict(friend='ねこ', pages=[{}, {}, *[dict(line=s) for s in lines], {}, {}])
        self.assertEqual(list(middle(book, labels)), ['perform', 'change', 'notice', 'state', 'talk', 'pause'])
        book['pages'][2]['line'] = 'あたらしい　うたに　はずみます。'
        with self.assertRaises(ValueError):
            list(middle(book, labels))
        self.assertEqual(edits(['move', 'pause'], ['move', 'share', 'change']), 2)

    def test_remove_metadata_and_ruby(self):
        data = io.BytesIO()
        with zipfile.ZipFile(data, 'w') as z:
            z.writestr('book.txt', ('題名と著者\r\n-----------------------\r\n'
                       '【テキスト中に現れる記号について】\n（例）月《つき》\n-----------------------\n'
                       '　｜小鳥《ことり》が［＃注記］海へ行きました。――一九二四・一――\n'
                       '底本：山と川\n入力者：花').encode('cp932'))
        self.assertEqual(body(data.getvalue()), '小鳥が海へ行きました。')
        self.assertEqual(key('｜星《ほし》　が！'), key('星が。'))
        self.assertEqual([t[0] for t in tokenize('鳥がいました。小鳥は、海へ行きました。')], ['鳥', '海'])

    def test_one_edition_per_family(self):
        rows = manifest()
        self.assertGreaterEqual(len(rows), 200)
        self.assertEqual({r['split'] for r in rows}, {'train', 'test'})
        train = {r['family'] for r in rows if r['split'] == 'train'}
        self.assertFalse(train.intersection(r['family'] for r in rows if r['split'] == 'test'))
        for field in ('id', 'family', 'textHash', 'sha256'):
            with self.assertRaises(ValueError):
                check([rows[0], {**rows[1], field: rows[0][field]}])
        with self.assertRaises(ValueError):
            check([{**rows[0], 'split': 'train' if split(rows[0]['family']) == 'test' else 'test'}])

    def test_fail_closed_on_rights(self):
        row = manifest()[0]
        for field, bad in [('translator', '訳者'), ('rights', ''), ('died', '2000'),
                           ('workFlag', 'あり'), ('personFlag', 'あり'), ('edition', ['']),
                           ('card', 'https://example.org/'), ('input', ''), ('proof', '')]:
            with self.assertRaises(ValueError):
                check([{**row, field: bad}])
        with self.assertRaises(ValueError):
            edition([['著者'], ['翻訳者']])

    def test_work_boundaries_and_export(self):
        counts = fit([tokenize('木から鳥が飛ぶ。'), tokenize('星と月。')], [])
        self.assertNotIn('星', counts.get('鳥', {}))
        self.assertEqual(counts['木']['鳥'], 1)
        rows = manifest()
        raw = (ROOT/'projects/ai-picture-book/story-v4.bin').read_bytes()
        self.assertEqual(raw[:4], b'PB04')
        data = json.loads(raw[4:])
        self.assertEqual(set(data), {'counts', 'goals', 'edges'})
        train = {r['id'] for r in rows if r['split'] == 'train'}
        self.assertEqual(sum(data['counts']['start'].values()), len(train))
        self.assertEqual(sum(data['counts']['end'].values()), len(train))
        self.assertEqual(lexicon(data['counts'], train), (data['goals'], data['edges']))
        for _, _, _, *versions in data['edges']:
            for page in itertools.chain.from_iterable(versions):
                if 'とけいだい' in page:
                    self.assertTrue(page.startswith('clock:'), page)
        with self.assertRaises(ValueError):
            lexicon(data['counts'], set())
        with self.assertRaises(ValueError):
            lexicon({}, train)
        self.assertNotIn(b'https://', raw)
        self.assertTrue(all(r['author'].encode() not in raw for r in rows))
        self.assertFalse((ROOT/'projects/ai-picture-book/works.jsonl').exists())
