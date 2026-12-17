# Longer Japanese picture books with Aozora Bunko

For [#96](https://github.com/takahirox/sandbox/issues/96) I adapted the
[reader](ai-picture-book.md) on longer synthetic stories and human-written
children's fiction. The biggest change is how much story fits between
page turns. I would still preview the book before reading it to a child.
Longer stories give the characters more to do and also give this small
model more opportunities to contradict itself.

## What readers get

I ran the [v7 release](https://github.com/takahirox/sandbox/tree/01be053)
and v8 with the same independent random seeds 1–24, no history, and kept
every result. Counts use predicted kana with role markers, excluding
punctuation and spacing. The per-page count uses the displayed animal
and the two-character child marker. The browser resolves some readings
in context after the copy check. This table and the training-text
overlap audit use the [original v8 decoder](https://github.com/takahirox/sandbox/tree/f979135e9f48b3b1400440ba39f4e4a2b09a3470).
The [ranking replay](#ranking-replay) below covers the subsequent change.

| Independent draws | V7 | V8 |
| --- | ---: | ---: |
| Complete books | 24 | 24 |
| Distinct texts | 24 | 24 |
| Distinct title nouns | 15 | 17 |
| Median characters per book | 178.5 | 384 |
| Median characters per page | 11 | 23 |
| Pages ending in an added ellipsis | 187 of 399 | 0 of 387 |
| Proposals including failures | 118 | 135 |

V8 produced 22 books of 16 pages, one of 17 and one of 18. Of 387
pages, 360 ended in a full stop, 19 in a closing quote and eight at a
comma. Some short dialogue pages still work best as a single line.

### Reading complete books

The [twelve pairs of complete books](picture-book-v8-samples.md) use
seeds 1–12 again, this time rolling the six most recent title IDs
independently for each version. There were 12 v8 titles across 75
proposals, compared with 10 across 51 for v7. These are development
examples. I used some of these seeds while revising the decoder.
The seeds do not prescribe the same plot.

* In 1 the view from high on the bird's flight gives a sense of scale.
  The child carries the bird, and the cat's unexplained absence makes
  the consolation puzzling. V7's fairy also gave a confusing instruction,
  but the flower planting paid off.
* In 2 the child and panda set off together, encounter a wave, react to
  the danger and reach the shore. It is easier to follow than v7's
  singer, though they build a boat after already having one. In 3 a
  speaking shell leads into a dive among the fish. The seaside imagery
  carries through to the goodbye. The wish is never clearly stated.
  V7's shorter alien visit makes a more straightforward exchange.
* In 4 the stone takes the child to the future. When it's time to go
  home the ending sends the child back to the future. In 5 the blowing
  leaf, key box, door and flowers make a sequence worth illustrating,
  but the key is used before the door appears. The final comparison
  庭とはずっと美しく見えました is ungrammatical. V7's rescue in 5
  has a clearer purpose.
* In 6 the snowman moves a little, the companion wants to know what
  the child is making, and the final smiles make it grow. The stone
  goes unused. In 7 the hard object under the sand and a box full of
  coins reward the digging, but the child also wants to open a coin.
  In 8 imagining flight becomes a hilltop takeoff followed by thunder,
  a call for help and a safe return. How the rescue works is missing.
* In 9 the alien's blue skin transfers to the child and a proposed space
  trip becomes a swim. V7's seed growing into a flower is stronger.
  In 10 losing a drawing gives the child a reason to persevere, but the
  companion's change of heart is unexplained. In 11 repeated references
  to the child's own voice make the speaker hard to identify. In 12
  the stone journey echoes 4 and the child leaves the forest twice.

Japanese dialogue and short descriptions often read smoothly. The
longer form makes pronoun errors, generic morals, tense shifts and
repeated actions especially noticeable. I see better pacing on the
page and occasional more developed scenes. I cannot claim consistent
improvement in causal writing or endings, or isolate a literary style
effect from the length and decoding changes.

### Ranking replay

The original decoder rewarded outcomes even when the narration repeated
them. With the original title history, seed 9621's second proposal
restated making friends across four pages. Its score fell from 2.53 to
0.53 after matching 作ることができた, 作りました and 友達になり.
Seed 9623's fifth proposal described the island shaking twice in one
sentence (島は揺れ、島が揺れました). Its score fell from 2.76 to
0.91. Both now fall below the 2.45 early exit. A detected action loop
reduces the score and cancels positive outcome bonuses for the whole
proposal. It can still win when alternatives are weak or time runs out.

I read all three 16-page books from the revised session. The first
selection changes the subsequent title history.

* In 9621 (ほん, six attempts) the child opens a magic book, visits an
  old town and closes the book to return home. The guiding voice
  goes unexplained, but the ending follows from the opening.
* 9622 (き, five attempts) moves from a wish for friends to playing
  together and thanking the child. The garden sentence on page eight
  breaks down grammatically and the child's sadness is unexplained.
* 9623 (ふうせん, eight attempts) follows a call to a balloon with a
  flight and a goodbye. The sky trip is described several times and
  the child's landing is missing.

I also ran the Chromium layout check on the built site with these three
seeds. The same titles and attempt counts came back. All 48 pages fit
at 390 × 800, 412 × 820 and 1280 × 720 without clipping or scrolling.

Replaying the twelve published session examples left all twelve texts
unchanged. Of 24 independent draws, only 6 and 7 changed. The repeated
friendship and double book closing disappeared. Both replacements take
place underwater. In 6 a companion appears without introduction and in
7 the promised treasure hunt gives way to swimming. All 24 texts were
distinct across 136 proposals, with 17 titles, 387 pages and medians of
385 characters per book and 23 per page. I did not rerun the training
overlap audit on the replacements.

## Sources and training

The [preparation script](../scripts/ai-picture-book/long_stories.py)
starts from the pinned v7 export, including its 5,120-token vocabulary.
[V7](picture-book-v7.md) learned from 68,137 filtered SimpleStories-JA
stories with a second stage on 10,826 shorter versions. Its vocabulary
was selected on synthetic training data alone.

* **Aozora Bunko.** I verified all 226 entries in the
  [original](../scripts/ai-picture-book/works.jsonl) and
  [additional](../scripts/ai-picture-book/additional-works.jsonl)
  manifests with the [catalog and edition checks](../scripts/ai-picture-book/corpus.py).
  These check the author and edition, both rights flags, K913, a single
  author with no translator, death by 1967, archive and normalized text
  hashes and near duplicates. See the [edition policy](picture-book-v4.md#provenance-and-rights)
  and [attribution](../projects/ai-picture-book/LICENSE.txt). The existing
  public-domain designation is for the pinned Japanese editions.
  The 29 held-out title families supplied no tokens, vocabulary or
  fingerprints. Of the 197 training works I used the 153 with modern
  kana as candidates, leaving historical spelling for a future
  normalization pass. After filtering, 152 contributed, including 116
  by 小川未明. This is a substantial author imbalance.
  [Counts by edition ID](../scripts/ai-picture-book/v8-editions.json)
  join to the titles, authors, input and proofreading credits, cards
  and source editions in the manifests.
* The corpus loader removes colophons, ruby and editorial marks and
  applies NFKC. I restored Japanese question and exclamation marks.
  MeCab/IPADIC supplies word and reading pairs. Unsupported symbols
  and unreadable tokens drop out, and rare words fall back to kana.
  Non-overlapping passages end at a full stop outside speech or a
  closing quote. Very long individual units, trailing fragments,
  passages below 32 words and passages hitting a disturbing-language
  filter are skipped. The filter is incomplete. No passage crosses a
  work boundary. An untitled plan separates this prose from personalized
  stories. Only 127 retained final passages teach an end token.
* **SimpleStories-JA.** I reverified the SHA-256 of all four shards at
  [the pinned revision](https://huggingface.co/datasets/SimpleStories/SimpleStories-JA/tree/d25370316dd77ec0ee4fd9db57bfe57075cf4b90).
  I selected 330–680 source characters, at least 13 full stops and
  balanced dialogue. I reused v7's topic/theme holdout, approximate
  wording and action-triple filters, and content and name exclusions.
  Role checks reject some ambiguous protagonists. When possible I
  trim an introductory setting to start at the child's first mention.
  The resulting training rows cover 38 title nouns and 2,460 title
  and detail pairs. Median row length including controls is 266.
  Another 289 stories were reserved for validation.

The [MLX trainer](../scripts/ai-picture-book/train_transformer.py)
restores all v7 matrices from the row-scaled int8 download and adapts
all layers. Width 256, six layers, four heads and rotary positions
support a longer 448-step context, up from 256, without adding weights.
Each pass draws every row once, including the short final batch.
The 7,224 synthetic rows contribute 1,979,053 next-token targets and
768 literary rows contribute 296,028, or 13.0% of the combined targets.
That fraction describes adaptation, not the much larger v7 pretraining
run. Batches are length sorted then shuffled. I used seed 96, batch
size 32, AdamW, 35 warmup steps and cosine decay from a peak of 0.00035.

The three passes used 7,992 rows each. Mean validation batch losses
were 1.387, 1.363 and 1.359. A two-pass refinement on 1,119 examples
favoring concrete actions raised this to 1.416 and 1.420. It produced
a book opened repeatedly without closing and a trip planned after
arrival. I kept mixed pass three. As a separate check, I measured
token-weighted cross entropy in nats on the same rows with both exported
models, extending v7's rotary positions for this comparison.

| Rows | V7 | V8 |
| --- | ---: | ---: |
| Longer synthetic training | 1.615 | 1.201 |
| Literary training | 4.861 | 3.112 |
| Longer synthetic validation | 1.615 | 1.366 |

The training rows and losses show learning on both sources. The
literary loss is in-sample and says nothing about unseen authors.

## Browser and reuse checks

The [decoder](../projects/ai-picture-book/model.mjs) samples a title,
detail, cast and continuous prose. It waits for at least 14 sentence
stops and position 225 before accepting the learned end token outside
dialogue. End probability rises for longer books. Earlier trials
repeated discoveries and strung together abstract advice. I used
temperature 4.5 for titles and 0.58 for prose, discounted generic terms,
and rewarded narrated outcomes in the second half. The action checks
track some completed visits and openings. They can miss implied subjects
and penalize intentional refrains. Pagination minimizes a cost around
38 spaced characters, strongly preferring sentence boundaries. It
reserves room for a 12-character name. An unpageable proposal fails
without inserting any words or punctuation.

The [audit](../scripts/ai-picture-book/audit_long.py) reconstructs all
86,910 distinct normalized 32-bit fingerprints from the training rows,
including v7. The reader rejects matching books before personalization.
A collision can reject an original. For the independent draws I also
compared normalized readings using twice the longest common subsequence
length divided by total length.

| Nearest text, median / maximum | V7 | V8 |
| --- | ---: | ---: |
| Another draw | 44.8% / 53.4% | 40.9% / 49.6% |
| V7 training including adaptations | 53.1% / 64.5% | 44.5% / 51.6% |
| Longer synthetic training | — | 43.9% / 53.8% |
| Literary training passages | — | 32.1% / 33.8% |

No whole-book copies surfaced. Unequal lengths depress the comparison
with shorter v7 training stories. Shared phrases and plots can escape
this test, especially across literary window boundaries.

### Local site build

The [worker](../projects/ai-picture-book/worker.mjs) checks the
7,185,778-byte [asset](../projects/ai-picture-book/story-v8.bin)
against SHA-256
`217870c02e10a12747ce5916d0b1eeae82f1677135a1eb6af8e004bd47566019`.
Model arrays and caches use 31,781,632 bytes, excluding the download,
images and JS objects. The worker gets recent title IDs only. It tries
up to eight proposals, returning the best complete book available
at a proposal boundary after ten seconds of inference. A slow device
can therefore select a different book. The overall cancellable timeout
is 45 seconds including loading and JPEG creation.

I ran [the smoke check](../scripts/ai-picture-book/evaluate.mjs)
on the built site in Chromium 153.0.8010.12 on an M4 Max. These are
local milliseconds with a fictional portrait, そら and the first three
session seeds. Each book had 16 pages. The links show the actual
illustrations in contact sheets with separately wrapped captions.

| Book | Attempts | Load and initialize | Inference | Click to paint |
| --- | ---: | ---: | ---: | ---: |
| [ことり](picture-book-v8-1.jpg) | 8 | 29.6 | 6841.6 | 7233.1 |
| [ふね](picture-book-v8-2.jpg) | 1 | 32.5 | 757.7 | 1100.0 |
| [かい](picture-book-v8-3.jpg) | 8 | 29.2 | 7321.6 | 7665.2 |

The smoke check saved each book locally, decoded every image and checked
the personalized text and rendered line rectangles on every page.
An earlier wide layout scrolled by up to 23 pixels. I reduced the maximum
illustration height on short wide screens. All three final viewports fit
without scrolling or clipping. Counts below use the live reader.

| Viewport | 1 line | 2 lines | 3 lines | 4 lines |
| --- | ---: | ---: | ---: | ---: |
| 390 × 800 | 2 | 26 | 17 | 3 |
| 412 × 820 | 3 | 31 | 14 | 0 |
| 1280 × 720, paired pages | 12 | 33 | 3 | 0 |

The animal now appears after its introduction. The shell book switches
between beach and underwater scenes. The limited drawing vocabulary
can still miss a key, a gesture or who is carrying whom. The tests
cover local speech, cancellation, rotation, storage and old books.
These measurements do not predict physical phone speed, cold downloads,
every name length or voice quality.

## Reproduction

Run from the repository root on Apple silicon with the [browser
dependencies](../README.md#build-and-preview-locally). GPU training
can vary. The first preparation command also reconstructs the original
short rows for the reuse audit. Only the pinned v7 export and the
second preparation command are needed to train v8.

```sh
cache=$(mktemp -d)
p=scripts/ai-picture-book
a=projects/ai-picture-book
git archive 01be053 "$a" | tar -x -C "$cache"
cp "$cache/$a/story-v7.bin" "$cache/"
uv venv --python 3.13 "$cache/env"
py="$cache/env/bin/python"
uv pip install --python "$py" mlx==0.32.5 numpy==2.5.5 pyarrow==26.0.1 \
  mecab-python3==1.0.12 ipadic==1.0.0 rapidfuzz==3.14.7
"$py" "$p/library.py" prepare "$cache"
"$py" "$p/long_stories.py" "$cache"
cmp "$cache/editions.json" "$p/v8-editions.json"
"$py" "$p/train_transformer.py" "$cache" --mixed
shasum -a 256 "$cache/mixed3.bin" "$a/story-v8.bin"
# Optional rejected refinement
"$py" "$p/train_transformer.py" "$cache" --mixed --refine
node "$p/compare.mjs" --json --draws=1-24 "$cache" > "$cache/old.jsonl"
node "$p/compare.mjs" --json --draws=1-24 > "$cache/new.jsonl"
"$py" "$p/audit_long.py" "$cache" "$cache/old.jsonl" "$cache/new.jsonl"
node "$p/compare.mjs" --session=1-12 "$cache" .
node "$p/compare.mjs" --session=9621-9623
python3 -m unittest discover -s tests -v
node --test tests/ai-picture-book.test.mjs
python3 scripts/build_site.py
node "$p/evaluate.mjs" _site --samples --layouts
```

All 25 Python and 49 picture-book Node tests passed. The site built
successfully. Its model and decoder matched the source files, and all
48 browser pages matched the seeded Node replay.

## Deployment

Pending merge of [#96](https://github.com/takahirox/sandbox/issues/96).
After merge, check the Pages workflow for that revision and verify
the [published reader](https://takahirox.github.io/sandbox/projects/ai-picture-book/)
downloads the v8 digest above and generates a complete illustrated
book. Record the revision, run URL, browser and page count here.
