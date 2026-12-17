"""Fast, offline regression checks. Full source verification runs at training time."""
import io
import json
import struct
from pathlib import Path
import sys
import unittest
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts/ai-picture-book'))
from audit import annotations, edits, middle
from corpus import body, check, edition, key, manifest, split
from train_events import fit, tokenize
from train_prose import encode
import stories
import library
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

    def test_historical_events_respect_work_boundaries(self):
        counts = fit([tokenize('木から鳥が飛ぶ。'), tokenize('星と月。')], [])
        self.assertNotIn('星', counts.get('鳥', {}))
        self.assertEqual(counts['木']['鳥'], 1)

    def test_neural_targets_include_the_prose_between_nouns(self):
        bird = ('鳥', 'とり', False)
        stop = ('。', '。', True)
        lines = [[bird, ('が', 'が', True), (verb, kana, False), ('た', 'た', True), stop]
                 for verb, kana in [('来', 'き'), ('鳴い', 'ない')]]
        vocab, rows = encode([[line] for line in lines], minimum=1)
        for row, line in zip(rows, lines):
            self.assertEqual([vocab[i] for i in row], ['<start>', '<finish>', bird, *line])

    def test_whole_story_targets_and_splits(self):
        rows = stories.editions()
        self.assertGreater(len(rows), len(manifest()))
        self.assertEqual(29, sum(r['split'] == 'test' for r in rows))
        vocab = stories.SPECIAL + [('星', 'ほし', False), ('。', '。', True),
                                   ('そ', 'そ', False), ('ら', 'ら', True)]
        index = {w: i for i, w in enumerate(vocab)}
        self.assertEqual(stories.encode([vocab[4], vocab[5], ('空', 'そら', False), vocab[5]], index),
                         [1, 4, 4, 5, 6, 7, 5, 2])

    def test_alternate_prefix_masks_only_the_conditioning_text(self):
        from unittest.mock import Mock
        star = ('星', 'ほし', False)
        moon = ('月', 'つき', False)
        stop = ('。', '。', True)
        hero = ('$H', '$H', False)
        vocab = stories.SPECIAL + [hero, star, moon, stop]
        book = ('星', [hero, star, stop, moon, stop], [3])
        alternate = ('星', [hero, moon, star, stop, star, stop], [4])
        rng = Mock(random=lambda: 0, integers=lambda size: 0)
        row, start = stories.target(book, alternate, {w: i for i, w in enumerate(vocab)}, rng)
        self.assertEqual(len(row), stories.LIMIT + 1)
        self.assertEqual([vocab[i] for i in row[:start+1]], ['<book>', star, hero, moon, star, stop])
        self.assertEqual([vocab[i] for i in row[start+1:] if i], [moon, stop, '<end>'])

    def test_role_normalization_preserves_relationships(self):
        self.assertEqual(library.normalize('女の子は友達を呼んだ。彼女は猫と友達になった。'),
                         ' Ｈ は Ｆ を呼んだ。 Ｈ は Ｆ と友達になった。')
        self.assertEqual(library.normalize('友達を作った。友達ができた。'), '友達を作った。友達ができた。')

    def test_shared_words_and_action_families_are_independent_vetoes(self):
        unique = library.Unique()
        text = 'あめあがりにふたりでかわへいきましたちいさなふねをうかべてどこまでいくのかみているととりがとまりました'
        self.assertTrue(unique.accept(text, ['行く', '浮かべる', '止まる']))
        self.assertFalse(unique.accept(text + 'よ', ['見る', '拾う', '歩く']))
        self.assertFalse(unique.accept('おおきないけでかもをまちました', ['行く', '走る', '浮かべる', '喜ぶ', '止まる']))
        self.assertTrue(unique.accept('あさはやくからおにぎりをにぎりました', ['止まる', '浮かべる', '行く']))

    def test_plan_predicts_late_motif_and_companion_before_prose(self):
        tokens = [('$H', '$H', False), ('池', 'いけ', False), ('月', 'つき', False),
                  ('$F', '$F', False), ('池', 'いけ', False), ('。', '。', True)]
        vocab = stories.SPECIAL + list(dict.fromkeys(tokens))
        index = {w: i for i, w in enumerate(vocab)}
        self.assertEqual(library.plan(tokens, [(1, '池'), (2, '月'), (4, '池')], index),
                         [1, 5, 6, 7, 4, 5, 6, 7, 5, 8, 2])

    def test_literary_windows_preserve_sentences_and_end_only_once(self):
        from long_stories import CONTEXT, passages
        word = ('風', 'かぜ', False)
        stop = ('。', '。', True)
        quote = ('「', '「', False)
        close = ('」', '」', True)
        index = {t: i for i, t in enumerate([word, stop, quote, close], 4)}
        first = [word]*(CONTEXT-8) + [stop]
        second = [quote, word, stop, word, close]
        self.assertEqual(list(passages(first+second, index)), [(first, False), (second, True)])
        self.assertEqual(list(passages(first+[word], index)), [(first, False)])

    def test_shipped_literary_passages_are_from_eligible_training_editions(self):
        counts = json.loads((ROOT/'scripts/ai-picture-book/v8-editions.json').read_text())
        eligible = {r['id'] for r in stories.editions()
                    if r['split'] == 'train' and r['spelling'] == '新字新仮名'}
        self.assertTrue(counts.keys() <= eligible)
        self.assertEqual((len(counts), sum(counts.values())), (152, 768))

    def test_neural_export(self):
        rows = stories.editions()
        raw = (ROOT/'projects/ai-picture-book/story-v8.bin').read_bytes()
        magic, length, width, layers, heads = struct.unpack_from('<4sIHBB', raw)
        self.assertEqual((magic, width, layers, heads), (b'QT01', 256, 6, 4))
        vocab = json.loads(raw[12:12+length])
        self.assertEqual(vocab[:4], stories.SPECIAL)
        self.assertEqual(len(vocab), 5120)
        words = {word for word, kana, join in vocab[4:]}
        self.assertTrue({'$H', '$F', 'は', '。', '見', 'た', '「', '」'} <= words)
        self.assertFalse((ROOT/'projects/ai-picture-book/teacher-stories.tsv').exists())
        self.assertNotIn(b'https://', raw)
        self.assertTrue(all(r['author'].encode() not in raw for r in rows))
        self.assertFalse((ROOT/'projects/ai-picture-book/works.jsonl').exists())
