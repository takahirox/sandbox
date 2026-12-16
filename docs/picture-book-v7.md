# Japanese picture books beyond the 40 plots of v6

For [#94](https://github.com/takahirox/sandbox/issues/94), the
[reader](ai-picture-book.md) uses a new six-layer Transformer trained
from scratch. The [v6](picture-book-v6.md) weights and 80 dedicated
teacher stories contribute **zero** training draws.

## Where the stories came from

I downloaded and checked all four training shards of
[SimpleStories-JA](https://huggingface.co/datasets/SimpleStories/SimpleStories-JA/tree/d25370316dd77ec0ee4fd9db57bfe57075cf4b90).
The SimpleStories Project identifies the generator as GPT-4o-mini and
specifies MIT terms. See the [notice](../projects/ai-picture-book/LICENSE.txt).
These are synthetic stories. Some material will also have appeared in
v6's general language training.

I also fetched and verified the 226 Aozora editions in the
[original](../scripts/ai-picture-book/works.jsonl) and
[additional](../scripts/ai-picture-book/additional-works.jsonl) manifests
against the catalog, rights flags and hashes. The 197 eligible literary
works include older spelling and longer texts requiring windowing.
I chose to keep this training run entirely in the register of contemporary
short stories with dialogue. No literary works or evaluation editions
entered the vocabulary or training.

[Preparation](../scripts/ai-picture-book/library.py) verifies SHA-256,
filters for length, balanced dialogue, a recurring protagonist, enough
actions and a drawable topic, and rejects selected disturbing subjects,
name introductions and formulaic lessons. MeCab with IPADIC supplies
surface forms, readings, attachment flags and action lemmas.

* Of 80,427 candidates, 2,377 more contained という. Removing them
  reduced stray names. Some harmless descriptions were lost too.
* The wording check compares overlapping six-character shingles of
  normalized kana. It uses triples of neighboring bottom-16 hashes to
  find candidates, then checks for 55% coverage of the shorter set.
  It found no further matches. This approximate index can miss pairs.
* I removed 7,257 stories sharing a first, middle and last action
  signature with an earlier story. This uses independent verbs and
  verbal nouns with common generic verbs excluded. It ignores characters
  and props. Different actions can still express the same story and
  unrelated stories can share three actions.
* The remaining 70,793 stories were split by hashing the publisher's
  topic and theme together before vocabulary selection. Training has
  68,137 stories across 53 topic labels, 63 themes and 3,097 combinations.
  The 2,656 held-out stories occupy 124 other combinations. Neither
  combinations nor action triples cross that original split. Recomputing
  the triples after shortening stories for adaptation found 16 also
  present in the holdout. The source stories and topic/theme groups
  remain separate. These counts describe
  proxies for diversity. They cannot establish 68,137 original plots.
  For instance, the most common title token, 星, alone accounts for
  12,345 training stories.

## Training and iteration

The [trainer](../scripts/ai-picture-book/train_transformer.py) fits
each complete story in 256 steps, using a 5,120-entry vocabulary with
kana fallback. A book token predicts the main topic, then another noun
selected from the later two thirds of the story, then the presence of
a companion. The same network predicts all prose and the end token.
The training rows contain 8,999,768 non-padding tokens, including
controls. They cover 38 title words and 8,880 topic and detail pairs.
The detail can be absent. There is no inventory of pairs at inference.

The first run on 68,760 stories exposed serious problems. In one book
the child wished for rain after the rain had started. Another turned
making a friend into acquiring a fox. IPADIC sometimes split the temporary
name 花子 into two words, so the name slipped into generated books.
I switched to isolated role symbols, preserved generic uses of 友達,
tightened the adaptation filter and retrained from random initialization.
The reader also resolves readings such as 二人 and 木の下 across tokens.

The new base run uses five shuffled passes, length buckets and batches
of 32. Each epoch used 68,064 stories, dropping the last partial batch
in each bucket. AdamW has a peak learning rate of 0.0015 and cosine
decay. The second stage starts from this run's final checkpoint and
uses two passes at a peak of 0.00035 over 10,826 of its stories. It
starts at the child's first mention and favors stories with a turn,
an early noun returning late and no late introduction of the companion.
There are at most seven draws per source story across both stages.
These shorter versions add no independent plots.

## Browser tradeoffs

Width 256, four heads per layer and six layers increase capacity to
6,562,048 parameters. I kept rotary positions, RMSNorm, SiLU and the
existing JavaScript attention cache. This lets the same CPU reader run
on devices without WebGPU. Even at four bits per parameter a 150M
pretrained model would require about 75 MB of weights alone. I did
not benchmark that alternative.

The [worker](../projects/ai-picture-book/worker.mjs) verifies SHA-256
and expands the row-scaled int8 matrices. The [decoder](../projects/ai-picture-book/model.mjs)
samples a drawable title outside the recent history, predicts a second
detail and conditions on the companion and child roles. It discounts
repeated token runs and rejects malformed or exact copied books using
78,918 distinct 32-bit reading fingerprints including the shorter
training versions. A collision can reject a valid book. The check
precedes contextual reading corrections and pagination.

Up to five proposals compete on use of the predicted detail, a returning
noun, early companion presence, dialogue and average token surprise.
A sufficiently strong proposal stops the search. The score cannot test
causality. Only model weights, vocabulary and fingerprints ship. The
worker receives recent title IDs and no name or portrait. The main
thread handles literal name substitution, drawing, speech and storage.

## What changed in the books

**My judgment is a clear increase in variety and a mixed result for
read-aloud quality.** I would choose v7 for a reader who keeps asking
for another story. V6 is often better at a single carefully paced reveal.
V7 can invent a different development, but it can also introduce a
character twice, miss a cause or leave a question open. I wouldn't
claim an overall improvement in Japanese prose or consistently original
plots. An adult should still preview each book.

### Complete comparisons

I read the [unabridged samples](picture-book-v7-samples.md) from the
first six independent seeds and a separate six-book session with new seeds
9401–9406. Both models take the same inputs. There is no free-text prompt
field. The network picks a topic, so equal seeds need not give equal
titles. The second run exercises the evolving recent-title prompt.
Names are inserted locally after generation. Changing a portrait changes
the artwork, and changing a name alone does not change the plot.

* V6 seed 1 uses the echo's delay to make a duet possible. V7 seed 2
  uses the same theme of singing to tackle stage fright. The invitation
  to sing together is an understandable act of kindness. The extra
  うたいはじめました after applause weakens the last beat. The nearest
  training story also involves stage fright, a festival and applause.
  The friend offers encouragement and the singer takes a deep breath.
  Singing together changes the solution, though the broad arc is familiar.
* V6 seeds 2 and 3 give two well-motivated solutions to stalled boats.
  V7 seeds 3 and 6 both use clocks to visit the past. The dialogue in 3
  loses its referent. In 6 the chime motivates the return, but その くま
  arrives without introduction. A close training example visits an old
  town in conflict. The new friendship in 6 sits inside a familiar plot.
* V7 seed 4 turns the hat into a means of flight before the child falls
  and the hat escapes into the clouds. Its closest wording match is
  about the wind blowing a hat away. The fall and sudden laughter are
  jarring, especially for a young child. Searching all 68,137 surface
  texts for 帽子, 飛, 落, 雲 in that order gave zero hits, though ten
  included the other three in sequence without 落. This is evidence of
  recombination, with no guarantee of semantic novelty or safe behavior.
* In the fresh session v6's stopped clock and rumbling stomach (9404)
  deliver a better punch line than v7's talking shells. The child never
  explicitly takes them home. V7's mountain obstacle (9403) and treasure
  hunt (9406) have clearer forward movement. The latter introduces a map
  without explaining where it came from. V7 9402 invents ひこうかない.
  V6 9405 repeats the missing dumpling, and 9406 has a particularly
  good surprise when the walkers' own tracks supply the whiskers.

### Checks for reuse

[Comparison](../scripts/ai-picture-book/compare.mjs) uses independent
Mulberry32 seeds 1–64, with no title history, including every result.
[Audit](../scripts/ai-picture-book/diversity.py) compares role-normalized
readings without spacing and punctuation. Scores below use twice the
longest common subsequence length divided by combined length. V6 uses
displayed kana with the animal restored to a marker, which can conflate
a literal animal and the companion. V7 uses the raw predicted reading
before counter corrections. This differs from v6's historical
SequenceMatcher statistic. I recomputed both sets.

| Measure | v6 | v7 |
| --- | ---: | ---: |
| Books completed | 64 | 64 |
| Different title nouns | 19 | 27 |
| First proposal accepted immediately | 52 | 20 |
| Median nearest teacher similarity | 86.5% | 50.5% |
| Maximum nearest teacher similarity | 99.1% | 63.0% |
| Books reaching 80% similarity to a teacher | 44 | 0 |
| Median similarity to nearest other draw | 74.9% | 43.7% |
| Maximum similarity to another draw | 97.2% | 62.5% |

The reference sets are v6's 80 dedicated examples and v7's entire
68,137 plus 10,826 shortened training versions. No exact matches were
found. All 64 v7 action lists differed from each other and from the
training lists. **16 of 64** shared the three-action signature with
training. Only two predicted topic and detail pairs were absent from
training, 歌 with 願い and 帽子 with 雲. The first doesn't literally use
the second noun. These signals can miss related plots, as the clocks
show. A change of verb can break a signature without changing the story.

### Why stop here

The mean held-out batch cross entropy dropped from 1.626 to 1.353 over
the base run. Adaptation used 10,752 draws per epoch and raised it to
1.502 then 1.507 on general, untrimmed stories. I kept adaptation for
more direct personalized openings. The base run produced constructions
like “Sora was a Sora who loved music.” An experimental narrower pass
on 1,732 shorter examples raised the loss to 1.675 and still produced
a stone falling inside another stone and a castle built twice.

An early decoder produced 楽しい時間 in 20 of 64 books. Lowering
temperature and encouraging a timely end still gave 22. I settled on
temperature 0.64 for prose, with a soft discount for overused words,
a higher end probability after longer complete sentences and a penalty
for repeated passages and stock summaries. Three final books use that
phrase. I did not continue optimizing that count. A story can avoid
the phrase yet end just as vaguely. Further gains likely require a source
with better causal writing and a model that can track who did what.

## Local browser verification

The [7,153,810-byte asset](../projects/ai-picture-book/story-v7.bin) has
SHA-256 `dc3834d045c30602e4654252d64ceb47df15433362244dd4a013a1637f84c379`.
Numeric arrays including the attention cache total 29,421,568 bytes,
excluding the download, JavaScript objects and images. I tested the local site
build in Chromium 153.0.8010.12 at 412 × 820 on an M4 Max.
[The smoke test](../scripts/ai-picture-book/evaluate.mjs) used the
fictional portrait, そら and seeds 1–3 in order with title history.
It saved all three books, decoded every JPEG and checked the displayed
personalization on every page. All times are milliseconds. A cold
network load or slower CPU could exceed the 15-second deadline.

| Complete book | Pages | Proposals | Load and initialize | Inference | Click to paint |
| --- | ---: | ---: | ---: | ---: | ---: |
| [そらと にじ](picture-book-v7-1.jpg) | 16 | 2 | 30.1 | 857.7 | 1251.1 |
| [そらと かい](picture-book-v7-2.jpg) | 17 | 5 | 29.3 | 2302.2 | 2666.6 |
| [そらと ゆき](picture-book-v7-3.jpg) | 16 | 2 | 29.4 | 703.4 | 1049.9 |

V6's local measurements were 219–231 ms of inference. These longer
waits buy more alternatives. The rainbow bridge is easy to picture,
though the cloud question goes unanswered and そら doubles as the sky.
The shell glows at night, but sharing dreams falls short of granting
a wish. The melting snowman leads to a simple, reassuring decision to
try again. Its dialogue about touching snow makes little sense. The
drawing vocabulary is still limited and can miss a new detail.

## Reproduction

Run on Apple silicon from the repository root with Python 3.13 and the
[Playwright setup](../README.md#build-and-preview-locally). Preparation
downloads the pinned shards and keeps them and intermediates outside the
site. Training uses seed 94. GPU results can vary. Update the digest
in the worker if exporting a different model.

```sh
cache=$(mktemp -d)
uv venv --python 3.13 "$cache/env"
py="$cache/env/bin/python"
uv pip install --python "$py" mlx==0.32.5 numpy==2.5.5 pyarrow==26.0.1 \
  mecab-python3==1.0.12 ipadic==1.0.0 rapidfuzz==3.14.7
p=scripts/ai-picture-book
"$py" "$p/library.py" prepare "$cache"
"$py" "$p/train_transformer.py" "$cache"
"$py" "$p/train_transformer.py" "$cache" --refine
shasum -a 256 "$cache/adapt2.bin" projects/ai-picture-book/story-v7.bin
mkdir -p "$cache/old"
git archive b3472df projects/ai-picture-book | tar -x -C "$cache/old"
node "$p/compare.mjs" --json "$cache/old" > "$cache/v6.jsonl"
node "$p/compare.mjs" --json > "$cache/v7.jsonl"
"$py" "$p/diversity.py" "$cache" "$cache/v6.jsonl" "$cache/v7.jsonl"
node "$p/compare.mjs" --session "$cache/old" .
python3 -m unittest discover -s tests -v
node --test tests/ai-picture-book.test.mjs
python3 scripts/build_site.py
node "$p/evaluate.mjs" _site --samples
```

## Pre-merge checks

All 23 Python tests and 31 picture-book Node tests passed, including
the browser checks for local-only requests, cancellation, corrupt weights,
storage, narration, layout and legacy saved books. The full site build
succeeded. The built asset matched the source digest. The separate
three-book smoke test above used the built site.

## After merge

Pending. For the merge revision, check the Pages deployment run, fetch
the [published reader](https://takahirox.github.io/sandbox/projects/ai-picture-book/)
and verify its asset digest and a complete book with a fictional
portrait. Record the revision, deployment URL, browser and page count.
