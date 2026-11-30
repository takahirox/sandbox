# Local Japanese quiz experiment

The quiz generates three-choice questions on the device. A wrong answer can be
retried, and Next also skips. Read-aloud uses an available local Japanese voice
on request and stops when advancing or leaving the page. The gallery shows a
fixed, inert example without starting the worker or accessing storage or speech.
[Play the quiz](../projects/kids-ai-quiz/index.html)

## What changed for five-year-olds

The published GRU in the [#70 baseline](https://github.com/takahirox/sandbox/tree/60205e014ea882d858aa7c26ebd082ac7402cb95/projects/kids-ai-quiz)
learned from 18,200 examples and supplied all 288 sampled rounds. Its teacher
sampled 12 topics, with extra examples for mixed counting. Many rounds asked
for one association, match, count or spatial position. Topic and recent target rotation could still follow a question with
another question requiring the same reasoning. Numeric distractors often came
from anywhere in the range 0–9. The earlier corpus also included object names
that the verifier rejected for counting because a picture showed a cluster.
The owner and child's playtest motivated the revision. [Issue #70](https://github.com/takahirox/sandbox/issues/70)

The revised curriculum includes addition and subtraction stories without
pictured totals, finding the middle quantity, finding the neighbor of a
named object, filling a gap in a repeating picture sequence, classifying an
odd one out, combining color and shape clues, and predicting everyday
consequences. Familiar recognition rounds remain in the mix. Number stories
use single-digit quantities, short wording and nearby distractors. The two
wrong choices in a color-and-shape round each match one property. Sorting
uses pictured items from the same broad domain, such as kinds of food or means
of transport. For a gap in a pattern, one or both wrong choices occur
elsewhere in the picture row.

## Model and verifier

The 140,503-parameter, single-layer autoregressive GRU keeps the 48-wide
embedding and 96-wide recurrent state. Its 679 tokens cover words, short
phrases and puzzle notation. An offline procedural teacher generates 26,250
rows (15,864 unique), with 1,250 examples per teacher category.
The teacher uses the same safe picture vocabulary and curated factual
contrasts as the verifier. It holds out combinations by operation and
operands, groups of quantities, position and target, ordered neighbors,
and selected pattern tiles and gap positions. Training uses original
project data, and the source data, code and weights are MIT licensed.
[Offline teacher](../scripts/kids-ai-quiz/dataset.mjs) · [Project license](../projects/kids-ai-quiz/LICENSE.txt)

The model generates a topic token, a clue, a Japanese prompt, the correct
answer and two distractors. For example, it can propose a repeating unit,
three picture names, a gap and three references to its choices. The verifier
renders the proposed unit with its gap, then checks that matching periods
give one answer. It also checks the arithmetic of a story, sorts quantities
for an ordering puzzle, resolves the requested neighbor, or checks the two
named properties. These checks accept combinations absent from the teacher
by using the contents of the generated puzzle. The factual verifier still
checks wording and membership against a closed set of facts, including the
15 new everyday consequences. Prompt recognition has bounded wording and
accepts only forms whose meaning the verifier can determine. The worker
rejects invalid wording, pictures or answers before shuffling answer order.
[Verification](../projects/kids-ai-quiz/verify.mjs) · [New puzzle checks](../projects/kids-ai-quiz/challenges.mjs)

Next-token sampling uses temperature 0.85 and drops weights below 3% of the
peak. The first token is sampled from a preferred set for up to 12 attempts.
That set favors challenge types absent from the recent six rounds and makes
room for familiar topics after two challenge topics. The model supplies the
rest of the fields. Verified candidates are ranked by recent reasoning
family and then by whether the particular instance has been seen. The
worker broadens sampling for the remaining attempts, for at most 20
proposals of 56 tokens per round. It skips exact instances in the recent
window and can serve an older valid instance as coverage fills.
[Sampling](../projects/kids-ai-quiz/model.mjs) · [Candidate selection](../projects/kids-ai-quiz/generate.mjs)

Up to 160 recent nonpersonal content identifiers stay in local storage
and are reused on reload, including IDs from the previous model.
Concurrent tabs play independently and can replace the saved list.
If storage is unavailable, history works in the current tab. One worker
prepares at most one future round and has a 1.5-second deadline per request.
An HTTP 503 on the weight request or a startup timeout allows one background
retry while the child can play curated fallback rounds. Other failures use
fallback, and leaving the page cancels the worker. All inference assets are
same-origin static files. The quiz uses no telemetry or remote inference.
[Session lifecycle](../projects/kids-ai-quiz/session.mjs) · [Fallback](../projects/kids-ai-quiz/quiz.mjs)

## Seeded content comparison

The evaluator runs both checked-in models through their production candidate
selection and session storage with the same seeds (68–91). Each condition
plays 24 visits of 12 rounds. The reload comparison opens a new session each
visit with the prior local history. Fresh visits start with empty history.
Fallback uses the same 242-target bank for both versions. The checked-in
weights and session code from the baseline commit are extracted from Git.

An exact display revisit means the same displayed prompt, picture clue and
three choices, ignoring answer order. An instance collapses cosmetic
substitutions such as the picture on the same addition, commuted addends,
comparison direction for the same three quantities, and alternative wording.
Different instances can share the same underlying reasoning or factual
relationship. A near-repeat is a different
instance from a family in the preceding six rounds. For example, a picture
sum and a number story can both be in the addition family. Absolute and
relative positions share a family, and familiar instrument sounds use the same
family whether the question starts with the sound or the instrument.

| Reload sample, 288 played rounds each | Baseline GRU | Revised GRU | Fallback only |
| --- | ---: | ---: | ---: |
| Distinct reasoning or knowledge families | 28 | 31 | 19 |
| Distinct instances | 231 | 251 | 183 |
| Exact display revisits | 2 (0.7%) | 8 (2.8%) | 14 (4.9%) |
| Instance revisits | 57 (19.8%) | 37 (12.8%) | 105 (36.5%) |
| Same instance in the preceding six | 0 | 0 | 0 |
| Near-repeats in the preceding six, including reload boundaries | 28 (9.7%) | 2 (0.7%) | 38 (13.2%) |
| Distinct opening instances | 24 | 24 | 23 |
| Accessible rounds | 211 (73.3%) | 80 (27.8%) | 234 (81.3%) |
| Moderate rounds | 77 (26.7%) | 208 (72.2%) | 54 (18.8%) |
| Digit-only rounds with both distractors within 3 of the answer | 25 of 74 (33.8%) | 65 of 69 (94.2%) | 29 of 42 (69.0%) |
| Model / fallback | 288 / 0 | 288 / 0 | 0 / 288 |

The difficulty rubric is for a child who already knows basic shapes,
single-digit numbers and everyday objects. **Accessible** covers direct
recognition, single-group counting, a familiar association or an absolute
position. **Moderate** covers combining or removing quantities, selecting one
kind in a mixed count, comparing groups, inferring a sequence, finding a
relative position, sorting by category, using two properties, or predicting
a simple physical outcome. Familiar instrument sounds are scored as direct
recognition. Some terms and counting-by-two sequences may still be difficult
for a listener unfamiliar with them. The rubric describes the prompts. The
child’s response to these revised questions remains a playtest question.

Across independent fresh visits, exact displays recurred 19/288 (6.6%) for
the baseline and 23/288 (8.0%) after the revision. Instance revisits fell from
126/288 (43.8%) to 90/288 (31.3%). Within the fresh visits the baseline had
10 near-repeats and the revised version had zero. Including the transitions
between visits with empty storage gives 32/288 (11.1%) and 39/288 (13.5%).
The revision served 207 moderate rounds against the baseline's 58, with all
288 rounds per version served by the model. Identical prompts remain possible,
especially for small factual sets with fixed choices.

The revised reload sample served all eight new formats, with 16 relative
position, 26 middle-quantity, 23 two-clue, 30 picture-pattern, 19 consequence,
20 addition-story, 25 subtraction-story and 33 sorting rounds. The verifier
rejected 159 of 1,000 unconditioned proposals, compared with 200 for the
baseline. Relative positions and pictured counting still accounted for 111
of those 159, often because the generation named the wrong target or quantity.
The revised model generated a held-out ordering instance with groups of 2,
4 and 7. The supported universe is finite. It includes 169 familiar factual
targets, 15 consequence premises, 25 color/shape pairs, small positive
quantities, 19 picture names and four repeating rhythms. The model can compose
new scenes within those domains, with uneven coverage across valid combinations.

### Questions from the sample

| Source | Displayed question and clue | Displayed choices (answer in bold) |
| --- | --- | --- |
| Baseline | くびに つけるのは？ | **まふらー** / てぶくろ / くつ |
| Baseline | あわせて なんこ？ (✏️ ＋ ✏️✏️) | 5 / **3** / 9 |
| Baseline | おなじ ぶんずつ ふえるよ。つぎの かずは？ (0, 2, 4) | 8 / 0 / **6** |
| Revised | ほんの すぐ ひだりは どれ？ (🍄 📕 🌷) | **きのこ** / ほん / はな |
| Revised | おなじ ならびが つづくよ。はてなは なに？ (🍁 🍁 🍇 🍁 🍁 ？) | はっぱ / **ぶどう** / くるま |
| Revised | あおい はーとは どれ？ (colored shapes as choices) | **あおい はーと** / あおい しかく / あかい はーと |
| Revised | ふたつは みずの うえを すすむよ。なかま はずれは？ | ふぇりー / よっと / **でんしゃ** |
| Revised | おさらに みかんが 7こ。 5こ たべると、のこりは なんこ？ | 5 / **2** / 3 |
| Revised | かずの すくない じゅんに ならべると、まんなかは？ (groups of books) | **ほんが 3こ** / ほんが 4こ / ほんが 2こ |
| Revised | みずを こおらせると、どうなる？ | ゆげに なる / みずの まま / **こおりに なる** |
| Fallback | ばつの りんごを とると、いくつ のこる？ (🍎🍎 and a crossed-out 🍎) | **2** / 1 / 4 |
| Fallback | おうちで よむ ほんを かりるのは どこ？ | ぱんやさん / えき / **としょかん** |

Reviewing the first two distinct rounds per format found three understandable
options and one defensible answer in each of the 40 revised and 20 fallback
examples. Number stories and two-property rounds had plausible wrong answers
that used the same numbers or properties. Some familiar association rounds
still have easy-to-eliminate options, such as an unrelated action in response
to thirst. Browser tests check the actual gap and picture order, rendered
colors, three playable choices, reloads, retry feedback, focus, touch and
keyboard behavior. Unit tests check incorrect answers, duplicate choices,
multiple nonmembers, off-board references and distant numeric options.
Failure tests cover corrupt weights, unavailable workers, timeouts, HTTP 503, the
single-retry limit, navigation cancellation and local speech.

## Browser measurements

Chromium 153.0.8010.12 on an Apple M4 Max used a 390×740 touch viewport
and 4× CPU throttling on the page target. A Node 24.22.3 loopback server
served both versions, alternating order across 24 fresh contexts per version.
Startup ends when three enabled choices appear. Advance measures Next click
to the next playable round. Worker turnaround includes load and weight fetch
on the first request. Warm requests include scheduling and generation.
Timing and heap values are median / p95.

| Measure | Baseline GRU | Revised GRU |
| --- | ---: | ---: |
| Model file | 130,372 B | 162,263 B |
| First-play assets (raw / gzip) | 185,968 / 141,287 B | 230,321 / 174,525 B |
| First playable round | 76.4 / 98.5 ms | 78.0 / 83.5 ms |
| First advance | 2.8 / 40.8 ms | 2.5 / 6.1 ms |
| Warm advance | 2.5 / 45.0 ms | 2.2 / 5.6 ms |
| First worker turnaround | 39.1 / 45.9 ms | 39.6 / 45.3 ms |
| Warm worker turnaround | 11.9 / 15.2 ms | 12.9 / 15.3 ms |
| Worker sample and verify | 1.8 / 5.4 ms | 2.1 / 5.2 ms |
| Page JavaScript heap after GC | 2,090,840 / 2,094,108 B | 2,099,592 / 2,102,424 B |
| Resident model numeric buffers | 458,792 B | 567,416 B |
| Model / fallback rounds | 192 / 0 | 192 / 0 |

Transfer totals sum static assets and their separate gzip sizes, excluding
HTTP headers. The revised model adds roughly 32 KB of weights. Local
median startup rose by 1.6 ms, and the measured p95 advance improved in
both advance groups. The heap values cover the page, with worker weights
reported separately. The experiment leaves transient buffers, worker heap
overhead, full browser memory, network transfer latency, battery impact
and physical Pixel 7a performance unmeasured.

## Reproduce and verify

Training uses Python 3.13, PyTorch 2.9.1 on CPU with four threads, seed 70,
next-token cross-entropy and AdamW at learning rate 0.003, for 5,200 batches
of 96 rows. The first and last minibatch losses were 6.4958 and 0.7339.
The `QGR1` binary uses row-wise signed int8 matrices with float32 scales
and biases. The worker expands the weights once for scalar CPU inference.
[Trainer and exporter](../scripts/kids-ai-quiz/train.py)

```sh
python3.13 -m venv /tmp/kids-quiz-train
/tmp/kids-quiz-train/bin/python -m pip install torch==2.9.1
/tmp/kids-quiz-train/bin/python scripts/kids-ai-quiz/train.py
shasum -a 256 projects/kids-ai-quiz/quiz-gru-v2.bin

npm ci --prefix workers/persistent-counter
npm exec --prefix workers/persistent-counter -- playwright install chromium
node scripts/kids-ai-quiz/evaluate.mjs --browser
node --test tests/kids-ai-quiz.test.mjs tests/kids-ai-quiz-browser.test.mjs
python3 scripts/build_site.py
```

The shipped SHA-256 is
`4644effc95c4976dda1a2fe80d127d15419c1bbff0408aea52628491c3010ece`.
A second CPU run on the same host reproduced the artifact byte for byte.
Floating-point training results can vary across platforms. The evaluator
requires baseline revision `60205e014ea882d858aa7c26ebd082ac7402cb95` in
Git history. Omit `--browser` for the seeded content comparison alone.
[Evaluator](../scripts/kids-ai-quiz/evaluate.mjs)

Deployment verification is pending until merge. Check the Pages workflow
and load the published quiz to verify the new same-origin weights and
playable advances. The earlier model and its evaluation are available via
`git show 60205e0:docs/kids-ai-quiz.md`.
