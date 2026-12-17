# Japanese picture books beyond the 40 plots of v6

[V8](picture-book-v8.md) supersedes this model. For the historical code,
assets and reproduction steps use [revision 01be053](https://github.com/takahirox/sandbox/tree/01be053).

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

### Selecting a complete story

The first v7 decoder always requested a companion, even though only
3,036 of the 10,826 adaptation stories have that marker. The revised
decoder samples the model's cast prediction along with the two nouns.
This lets the child meet someone in the story without having to introduce
an extra animal. Seven of the 64 independent draws use the companion
marker. The illustrations can still include an animal when the prose
doesn't mention one.

Before ranking, the decoder checks explicit speakers on adjacent
question and answer tags, whether the tag precedes or follows the quote.
It rejects a child calling out to a second copy of the child. For a
nearby participant introduced with 近くにいる or そばにいた, it checks
the preceding sentence's subject if the current one is omitted.
It also checks some common verb inflections and the order of actions
involving the same object. For example, it treats 船を作りました
and 船が完成しました as two descriptions of completion. A decision to
build the boat may precede completion. A spoken wish doesn't count as
building it. A restart cue such as 再び allows another attempt. These
checks can miss an implied subject or reject two separate objects with
the same noun.

The score gives more weight to fluent continuations and a sustained
topic. It discounts repeated clauses, a companion arriving twice,
fragmented kana and turns introduced right at the end. The 1.2-point
repetition penalty also covers nearby actions with the same object
or selected changes of state with the same subject. It looks back
24 narration tokens, skips dialogue and allows explicit restarts.
It also catches a decision that restates its own purpose and adjacent
forms of 持って帰る and 持ち帰る. A deliberate refrain can still lose
points, and a paraphrase or an omitted subject can hide a repeat.
I dropped the bonus for words like しかし, which could reward a
disconnected turn.
Lowering prose temperature alone still produced contradictions. Allowing
eight attempts instead of five helped when the early draws were weak.
The first proposal reaching 2.6 wins. Otherwise the decoder keeps the
best surviving proposal. None of these checks add or rewrite text.

### Following a plan through to the ending

The next review found that fluent prose could still win immediately
even when the child taught a secret back to the characters who knew it.
I reduced the combined weight of a returning detail and title from
0.90 to 0.80. The decoder now looks for a narrated result after a
request, intention or problem. A search followed by finding the object
earns 0.65 points. A second wish or a claim in dialogue cannot supply
the result. A recognized goal still open at the end costs 0.90 points
instead. A likely reversal costs two points, even if another goal was
met. A final decision can also incur the existing late-turn penalty.

These checks use short Japanese word patterns. They track some explicit
speakers, objects, destinations and changes of state. Closing a letter
allows opening it again. Moving water leaves the location of a fish
unchanged. An implied subject, a new partner or a result expressed in
different words can fool these checks in either direction. The new
inflection and duplicate-child checks discard proposals outright.

The weights and 15-second deadline for generating the whole book are
unchanged. The worker receives recent title IDs and no name or portrait.
The main thread handles name substitution, drawing, speech and storage.

## What changed in the books before the action-order revision

The 30 sample pairs, 64-draw reuse measurements and timings below
describe the previous decoder at `099c455`. The latest selection checks
are [reported separately](#action-order-review).

The decoder rejects the six earlier proposals with role, action-order
and grammar errors before ranking. Four more proposals with short
action loops now lose on score. **V6 still has the stronger individual
reveals and more dependable cause and effect.** I prefer v7 for the
range of stories across many readings, with an adult preview.
I would not claim it has surpassed v6 in overall
Japanese prose. Its best conversations lead to an action the child can
understand. Its weakest still join fluent sentences with very little
connection between them.

### Complete comparisons

The [30 pairs](picture-book-v7-samples.md) include eight independent
draws from seeds 1–6, 18 and 50. Each of 9401–9406, 1501–1510 and
2601–2606 starts a separate session excluding the last six successful titles. The last
session was new to this comparison. There is no free-text prompt.
Both models receive the same seeds, but pick their own titles. Names
are inserted locally after generation. Changing the portrait changes
the artwork.

* **Independent draws.** V6's echo duet and two stalled boats make
  good use of sound, timing and physical detail. V7's glowing stone
  in 1 takes the child to space after a wish. The plain-form telling
  in 6 gives the child a clear way home by speaking a spell. But 2
  and 3 both introduce an alien from the sea, and 5 and 6 both open
  a portal through a book. The closest training stories for 3 and 5
  already contain the visitor from the waves and the trip to a festival
  in an old town, respectively. The shift from collecting shells to
  sharing the sound of the waves in 3 is a small variation.
* **Role collisions.** In the second proposal for 18 the child asked “Who are you?”
  and answered their own question. In the fourth for 50 the child called
  out to another child with the same name. Both now fail before ranking.
  In 18 a snow spirit
  speaks to the child, who rolls up snow and sees a path appear. The
  ending leaves the scenery to the imagination. In 50 the child and a
  talking tree are distinct, but a plan to retrieve a hat turns into
  making one with a stick. V6's shifting cloud shapes and the shell left
  by a visiting wave give both stories clearer payoffs.
* **Short repeats.** The new penalty changed four of the 64 independent
  draws (8, 10, 30 and 32). I also replayed 9411–9418 as a separate
  session. The proposals with a repeated shell pickup and trip home
  (8), repeated bathing in sunlight (10), a circular decision to protect
  the forest (32) and three disappearances of one shadow (9412) all
  scored below 2.6. In 9412 the eighth proposal lost to an earlier
  one about a wave sweeping away shells. Seed 8 now follows a wish
  for everyone's happiness with the child sharing a flower. Seed 10's
  talking tree never answers the question about the summit. In 32 the
  balloon returns, but the child's protest is hard to understand.
  In 30 the child twice listened to the same story. The new ending
  pits the child against a helpful shadow
  without explaining why. Removing a loop doesn't ensure a better plot.
* **9401–9406.** The invented ひこうかない from the first v7 run
  is gone. In 9405 a lonely butterfly gets a direct, kind answer,
  「わたしが ともだちに なろう！」. In 9406 the snowman is built
  once and plays with the child, but the child worries about melting
  after it has happened. The reappearance in the sky could be a lovely
  image if the story connected the two events. V6's snow drawing with
  footprints for whiskers is easier to follow. V6 also repeats the
  missing dumpling from seed 5 and the counting bird from seed 6.
* **Review session.** The old ranking accepted the fish questioning
  itself, the second snowman completion, the decision to build an
  already finished boat and 飛んでいきた. The [regression test](../tests/ai-picture-book.test.mjs)
  restores each original title history and forces the old cast choice
  without consuming an extra random draw. All four proposals now fail
  before ranking. In the normal rerun, 1506 gives a moon visitor a
  lasting consequence in the child's nightly sky watching. In 1508
  tending a tree pays off with fruit, though the advice is circular.
  In 1509 the pond voice doesn't answer the child's question, and 1510
  never explains how the fairy was helped. V6's 1504 loses grammatical
  sense, but its 1506 nest building and 1507 letter to spring give
  much more concrete endings.
* **2601–2606.** V7's 2605 turns mutual curiosity into a gift of a book.
  Searching the training surfaces for 宇宙人 followed by 本を渡 found
  two stories. In one the child gives a book to an alien asking about
  wisdom. I count this as a familiar solution. V7's 2602 promises travel
  into the past and lands in the future. In 2603 the speakers alternate
  correctly but the reply fails to explain the flower's beauty. V6's
  jumping hat in 2602 has a much better reveal. Its 2603 reuses the
  leaf boat from seed 3, and 2606 opens with the garbled あしもとをふらせます.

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
| Different title nouns | 19 | 26 |
| First proposal accepted immediately | 52 | 16 |
| Median nearest teacher similarity | 86.5% | 51.9% |
| Maximum nearest teacher similarity | 99.1% | 64.5% |
| Books reaching 80% similarity to a teacher | 44 | 0 |
| Median similarity to nearest other draw | 74.9% | 45.4% |
| Maximum similarity to another draw | 97.2% | 57.5% |

The reference sets are v6's 80 dedicated examples and v7's entire
68,137 plus 10,826 shortened training versions. No exact matches were
found. All 64 v7 action lists differed from each other and from the
training lists. **18 of 64** shared the three-action signature with
training. Three predicted topic and detail pairs were absent from
both training stages. The first v7 decoder had 27 titles and a median
nearest training similarity of 50.5%. The revised ranking retains much
of that variety, with little movement in these measures. The paired
aliens and book journeys show how much plot overlap a wording or
action metric can miss.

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
for repeated passages and stock summaries. Four of the revised 64 books
use that phrase. I did not continue optimizing that count. A story can avoid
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
| [そらと ほし](picture-book-v7-1.jpg) | 16 | 5 | 35.3 | 2312.9 | 2716.6 |
| [そらと かい](picture-book-v7-2.jpg) | 16 | 1 | 31.6 | 461.4 | 816.6 |
| [そらと なみ](picture-book-v7-3.jpg) | 16 | 1 | 30.7 | 460.1 | 799.7 |

Across the 64 independent draws the decoder used 233 attempts, with
ten books using all eight. I also ran seed 2 alone in a fresh Chromium
session to exercise all eight attempts. That 16-page book took 3527 ms
for inference and 3931 ms from click to paint. V6's local measurements
were 219–231 ms of inference. The revised shell story has an audible
plea and a clear response, but the reward grants a wish the child never
made. The drawing vocabulary can miss a new detail.

## Action-order review

The [tests](../tests/ai-picture-book.test.mjs) replay the original
title histories. This matters because a different title changes later
draws. The first proposal for 3085 fails on 青くていて. The fish returned
twice (3086), reversed knowledge exchange (3089), opening after reading
(3092), warning after melting (9406) and contradictory destination
(2602) all lose both early acceptance and the final comparison.

In the rolling 3081–3092 session, the light leads the child to the
snow country they wanted to visit in 3086. In 3089 an insect looking
for a friend gets an invitation to play hide-and-seek. The earlier
question about fish goes unanswered. In 3092 the child seems to hear
their own words about reflected sunlight. I also used trial sessions
6231–6242, 7141–7152, 8321–8332 and 4171–4182 while refining the
checks. They exposed both missed resolutions (water reviving a flower)
and false starts (deciding to make an already finished hat).

I then read every complete book in a separate session, 5631–5642, with
the same rolling history policy for v6, the previous v7 and this revision.
All three produced 12 books. The new ranker used 66 proposals for 11
different titles, up from 36 for 10 titles in the previous v7. V6 used
12 for nine titles. The extra attempts are a real cost.

* The previous 5632 put the child outdoors and then said they could
  not go out. The new hat search reaches a recovery, though the dog
  and rabbit roles are confusing. The snowman in 5633 rewards persistence.
  In 5637 sharing bread replaces an encounter where an alien took a
  flower away before the child showed it to the alien.
* The tradeoff is clearest in 5638. The previous wish for friends
  came true. Now a broken clock disappears without bringing the child
  home. In 5639 the mountain climb starts twice, and 5640 has a bird
  befriending itself. V6's 5640 reveals what a downward-facing flower
  is watching by having the child lie down beside it. That concrete
  discovery still makes a better read-aloud.

<details>

<summary>Two complete books from this session, with page turns marked by /</summary>

**5633 · そらと ゆきだるま**

そらは　そとに　でました。 / ゆきが　たくさん　ふっていて… / そらは　ゆきだるまを… / つくりたく　なりました。 / でも、　ゆきが　かたくて… / むずかしかったです。 / そらは　いっしょうけんめいに… / ゆきを　あつめました。 / なんども　しっぱい　しましたが… / あきらめませんでした。 / さいごに、　おおきな… / ゆきだるまが　できました。 / 「やった！」と… / そらは　おおよろこび。 / ゆきだるまは　えがおを… / みせてくれました。

**5638 · そらと とけい**

そらが　ふるい　とけいを　みつけました。 / その　とけいは　ふしぎな… / おとを　ならしました。 / 「なにだろう？」 / そらは　おもいました。 / とけいを　まわすと… / そらは　むかしの　まちに　とびました。 / そこには、　みなが　わらっていました。 / そらは　たのしく　あそび… / ともだちを　つくりました。 / しかし、　かえる　じかんが　ちかづくと… / とけいが　こわれてしまいました。 / 「また　あおう！」と… / そらは　いいました。 / とけいは　「また　きてね」と… / いい、　きえました。

</details>

I would keep the narrower gains in action order. These checks cannot
reliably resolve pronouns, infer missing events or make the model
explain an ending. This comparison gives me no basis to claim that
v7 has caught up with v6 on causal writing.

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
node "$p/compare.mjs" --session=1501-1510 "$cache/old" .
node "$p/compare.mjs" --session=2601-2606 "$cache/old" .
node "$p/compare.mjs" --session=9411-9418 .
mkdir -p "$cache/previous"
git archive 099c455 projects/ai-picture-book | tar -x -C "$cache/previous"
node "$p/compare.mjs" --session=3081-3092 "$cache/previous" .
node "$p/compare.mjs" --session=5631-5642 "$cache/old" "$cache/previous" .
python3 -m unittest discover -s tests -v
node --test tests/ai-picture-book.test.mjs
python3 scripts/build_site.py
node "$p/evaluate.mjs" _site
```

## Pre-merge checks

With the action-order revision, all 23 Python and 48 picture-book Node
tests passed. The site build preserved the model digest and the decoder
matched the source file. Chromium 153.0.8010.12 generated and saved four
16-page books on the build with seeds 1–4 in sequence. The books used
8, 8, 1 and 8 attempts. Inference took 3338, 3463, 451 and 3368 ms,
respectively.

Before the action-order revision all 23 Python tests and 44 picture-book
Node tests passed, including the browser checks for local-only requests,
cancellation, corrupt weights,
storage, narration, layout and legacy saved books. The full site build
succeeded. The built asset matched the source digest. The separate
three-book smoke test above used the built site. Fresh Chromium sessions
on the rebuilt site reproduced every page of independent seeds 2, 8,
10, 18, 30, 32 and 50 after substituting そら. I checked all 30 pairs
in the sample document against the replay, including もぐりました for
the dive in 9402.

## After merge

Pending. For the merge revision, check the Pages deployment run, fetch
the [published reader](https://takahirox.github.io/sandbox/projects/ai-picture-book/)
and verify its asset digest and a complete book with a fictional
portrait. Record the revision, deployment URL, browser and page count.
