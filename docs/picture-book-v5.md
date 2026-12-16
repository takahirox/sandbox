# Historical v5 Japanese picture books generated with a GRU

[V6](picture-book-v6.md) supersedes this model. Use
[revision 610a99d](https://github.com/takahirox/sandbox/tree/610a99d784c40089632315f310a21c3663756459)
for the following code, weights and reproduction steps.

For [#90](https://github.com/takahirox/sandbox/issues/90), the
[reader](ai-picture-book.md) runs a Japanese language model locally.
The shipped [weights](https://github.com/takahirox/sandbox/blob/610a99d784c40089632315f310a21c3663756459/projects/ai-picture-book/story-v5.bin) are 455,819 bytes.

## From books to weights

The [manifest](../scripts/ai-picture-book/works.jsonl) retains the editions,
authors, input and proofing credits, rights flags, source URLs, hashes and
family split from #88. [Preparation](../scripts/ai-picture-book/corpus.py)
checks all 213 editions against the catalog and verifies the ZIPs and cleaned
bodies. The PD-JP assessment is specific to those Japanese editions.
See [selection and rights](picture-book-v4.md#provenance-and-rights) and
the [license notice](../projects/ai-picture-book/LICENSE.txt). The manifest's
`aozora-events-1` identifies that original preparation. V5 uses the cleaned
prose directly, with no event extraction.

[Training](../scripts/ai-picture-book/train_prose.py) used 430,743 characters
from the 184 training works. The 29 held-out works contribute no vocabulary
or training targets. After limited spelling modernization and substitution
of child and animal markers, MeCab with IPADIC splits each sentence into
words, particles, inflections and punctuation. Each token retains its
surface form, hiragana reading and a spacing flag. In training, each sentence
starts with a copy of a subject token from that sentence, or a neutral marker.
A separate marker precedes the last sentence of a work.

A single-layer PyTorch GRU with 128-dimensional embeddings and 256 hidden
units learned next-token prediction from scratch over 2,868 token IDs.
Training sampled batches of 48 contiguous 48-step windows within individual
works, with 18% embedding dropout and 4,000 AdamW steps. Rare or unrecognized
tokens map to ID zero and are ignored as prediction targets. The QGR1 export
keeps the recurrent layer and 352 embedding and output rows including controls.
The [reading vocabulary](../scripts/ai-picture-book/reading-vocabulary.txt)
limits those rows to reviewed individual words and grammatical units.
Matrices use signed eight-bit weights with a scale per row.

## Browser generation

The [worker](../projects/ai-picture-book/worker.mjs) verifies the static
asset with SHA-256. The [decoder](../projects/ai-picture-book/model.mjs)
expands the weights, starts the GRU at zero and samples a drawable title
noun from the first predictions. It conditions each sentence on a focus
token and starts the first with the child's placeholder. For each subsequent
token it computes reset and update gates, updates the hidden state, projects
to vocabulary logits and samples with temperature and a probability cutoff.

The worker tries several continuations of the same prefix and retains the
state of the selected continuation. It favors recurring subjects and gentle
endings and checks length, repetition and punctuation. Each accepted sentence
must include a model-predicted full stop. It occupies one or two pages with
an ellipsis at a page turn. Illustration rules use the generated words.
The app inserts the name and draws the portrait after inference. No original
stories, authored scenes or fallback books are in the worker.

## Preview results

In Chromium 153 on macOS, the built site generated these books in sequence
with the fictional portrait and name そら. The [preview script](../scripts/ai-picture-book/evaluate.mjs)
fixed only the worker's random stream, used the repeat button for books two
and three, saved each book to IndexedDB, decoded every page image and checked
the displayed text against the worker output after name substitution. Each
link shows the complete book in reading order. Excerpts preserve page breaks
with a slash.

- [そらと くも, 20 pages](picture-book-v5-1.jpg) opens with
  “そらは、　しろい… / くもを　みていました。”
- [そらと うた, 18 pages](picture-book-v5-2.jpg) includes
  “くまは、　よろこんでいました。 / そらは、　ききました。”
- [そらと たいよう, 20 pages](picture-book-v5-3.jpg) includes
  “そのとき、　うさぎを… / おもいだしていました。 / すると、　うさぎが　きていました。”

The small, historical corpus is heavily weighted toward 小川未明.
The model can repeat phrases, switch subjects abruptly, misuse particles
or end without resolving a story. For example, the second book uses the
awkward “うたに　ひかっていました。” and the bear arrives after already
appearing. The illustrations can repeat or miss details. Vocabulary screening
cannot guarantee natural, original or age-appropriate combinations.

## Reproduction

Run from the repository root with Python 3.13 and the
[local browser setup](../README.md#build-and-preview-locally). Keep downloaded
editions outside the site. The export used Apple MPS with seed 90.
CPU training is supported. Results can vary by backend, so update the worker
digest when replacing the weights.

```sh
cache=$(mktemp -d)
python3 scripts/ai-picture-book/corpus.py fetch "$cache"
uv run --no-project --with torch==2.8.0 --with numpy==2.3.2 \
  --with mecab-python3==1.0.12 --with ipadic==1.0.0 \
  python scripts/ai-picture-book/train_prose.py "$cache"
shasum -a 256 projects/ai-picture-book/story-v5.bin
# a6e8d948815dc70f9ef71831d34353f398f71cf70033232e48772f4525ec6142
python3 -m unittest discover -s tests -v
node --test tests/ai-picture-book.test.mjs
python3 scripts/build_site.py
node scripts/ai-picture-book/evaluate.mjs _site --samples
```

## After merge

Pending. Check the Pages run for the merged commit and generate a book on
the published demo. Record the deployment result, model load and page count.
