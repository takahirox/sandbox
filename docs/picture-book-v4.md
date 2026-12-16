# Historical v4 Japanese picture books from story events

[V5](picture-book-v5.md) supersedes this model. Use [revision d33e913](https://github.com/takahirox/sandbox/tree/d33e913677a4f1dc0cacfc0429684836eaec2ad1)
for the v4 code, weights and reproduction steps.

For [#88](https://github.com/takahirox/sandbox/issues/88), the [reader](ai-picture-book.md)
shipped a **102,767-byte** statistical model. On the same 64 seeds as
[v3](picture-book-long.md), 64 books finished on the first try. None repeated a
full training work. Of 2,016 pairs of generated books, none shared even half
of the shorter book's distinct normalized 12-character passages. V3 had 76
such pairs. The new model still reuses short scenes and pairs each opening
with a particular payoff.

## What went into the model

The [manifest](../scripts/ai-picture-book/works.jsonl) is the frozen selection.
One JSON line represents one complete work. There are **213 works by 14
authors**, with 184 training examples and 29 held-out examples. No copies,
augmentation, page splitting, synthetic books or translations enter the counts.
There are 165 modern-spelling and 48 historical-kana texts in modern type.
小川未明 accounts for 137 works, 村山籌子 22, 新美南吉 14, 土田耕平 and
牧野信一 nine each. Nine other authors contribute 22. This is a historical
and author-skewed collection. It includes short children's fiction, animal
stories and Japanese retellings such as 浦島太郎. It has no scans of picture
books, child data or third-party art.

The starting point was the [Aozora Bunko extended UTF-8 catalog](https://www.aozora.gr.jp/index_pages/person_all.html).
I narrowed K913 to single-author Japanese texts with usable text ZIPs and
reviewable rights records, concentrating on short fiction. The broad modern
category alone had about a thousand entries, including long detective fiction
and war stories. Screening 887 candidate editions across both spellings gave
269 after length (200–9,000 characters) and conservative vocabulary filters
including violence, illness, slurs and bereavement. Requiring three motif
mentions and two distinct motifs left 236. The final selection excluded
23 more, including a preface, installments, uncertain material and duplicate
editions of かぶと虫 and 月夜とめがね. The retained bodies are 397–7,829
characters after cleanup. These were selection aids and editorial decisions,
not a certification that every original is appropriate to read aloud.
Reproduction starts at the exact allowlist. No open-ended author crawl or
fresh judgment about newly added editions is needed.

The [NDL API](https://lab.ndl.go.jp/service/tsugidigi/apiinfo/) supports metadata
and full-volume OCR. A [童話 metadata probe](https://lab.ndl.go.jp/dl/api/book/search?keyword=%E7%AB%A5%E8%A9%B1&searchfield=metaonly&size=10&withouthighlight=true)
included criticism, teaching material and collections. I inspected the
[OCR for PID 1168667](https://lab.ndl.go.jp/dl/api/book/fulltext-json/1168667),
a 1927 Grimm collection. Its 107 records include empty pages and front
matter. Page 10 mixes old orthography and damaged characters mid-sentence.
The volume credit identifies an editor, insufficient to verify each
translation. No NDL text was admitted. Expanding this way needs story
boundary annotation, scan-based correction, the 保護期間満了 rights check,
individual translator review and cross-collection deduplication. No other
licensed collections were used.

### Provenance and rights

[Preparation](../scripts/ai-picture-book/corpus.py) rechecks *all* catalog
rows per ID. It requires one 著者, both copyright flags なし, a death year
no later than 1967, Shift JIS and the pinned edition. Any translator or
extra contributor excludes the work. PD-JP records the Japanese assessment
for these specific texts. It makes no assertion about every jurisdiction.
See [Aozora's file-use rules](https://www.aozora.gr.jp/guide/kijyunn.html).
The manifest credits 青空文庫 for selected, reorganized catalog data under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). It includes
input and proofing credits, catalog card, ZIP URL and revision date.
The edition array lists base volume, publisher, first publication, input
edition and proofing edition. SHA-256 binds both original ZIP bytes and a
punctuation-insensitive body key. Archive the unmodified cache for exact
reruns if upstream changes. A mismatch stops training.

The transformation recorded as `aozora-events-1` decodes CP932, separates
the header, ruby guide and colophon, applies NFKC, removes ruby, editorial
marks, whitespace and date notes, then extracts events from the body.
Title reading after normalization is the family key. Duplicate IDs, keys,
URLs, files or body fingerprints fail closed. A second check rejects pairs
sharing over 45% of the smaller set of character 10-grams. Only one edition
per family is allowed. The first 32 SHA-256 bits of its key modulo eight
select held-out families at remainder zero. This can miss substantially
rewritten retellings. The historical spelling is interpreted through
alternate lexical forms, then rendered in new child-facing language. There
is no automatic OCR correction or attempt to republish cleaned originals.
The [license notice](../projects/ai-picture-book/LICENSE.txt) separates
original MIT contributions from the source works and metadata.

## Training and decoding

A small corpus of long, differently spelled works makes unconstrained
character generation risky for grammar and illustration alignment. V4 uses
a [variable-order event model](../scripts/ai-picture-book/train_events.py)
with a bounded Japanese realization vocabulary. It can learn a sequence
from a work without memorizing its wording. No v3 teacher rows enter v4.

1. Scan each work in order for 20 illustrated motifs, including seeds,
   wind, letters, birds and music. Collapse consecutive mentions. Sentence
   rules attach one of eight predicate groups when detectable, a dialogue
   flag and a restricted connective. For example, 贈る covers giving and
   receiving, while 待つ includes waiting and elapsed time. This is a
   lossy heuristic. 光 can be part of a name, and adjacent mentions
   need not be causally related.
2. Fit frequency tables in one deterministic pass over 4,923 tokens
   (4,739 transitions). Reset state at every work. Learn starts, ends,
   length, unigram, bigram, trigram, narrative third, action transitions,
   action given a pair, dialogue and connective usage. Quote particles
   and four polite reporting verbs are also estimated from the original
   Japanese. There are 4,645 nonzero count entries. PB04 stores these
   sparse integers and a UTF-8 lexicon after a four-byte header.
3. The [Japanese annotations](../scripts/ai-picture-book/wishes.txt) link
   57 opening problems, reminders and payoffs to training IDs. These are
   loose, newly written adaptations. For example, the early tulip in
   [51748](https://www.aozora.gr.jp/cards/001475/card51748.html) waits for
   spring. In our version the child tries to warm the sprout. Some changes
   are substantial. The tree and bird in 去年の木 can meet again.
   [198 short entries](../scripts/ai-picture-book/events.txt) supply
   one to three pages of drawable action for 188 of the 341 observed
   directed pairs. They are original connective scenes, including fantasy
   transformations. No route, source ID, source sentence stream or complete
   book is exported. The prose is deliberately constrained. The model
   generates the event sequence and aspects of the telling, while the
   vocabulary supplies most individual clauses.
4. The [worker decoder](../projects/ai-picture-book/model.mjs) weights
   opening problems by smoothed start and end frequencies, excluding
   six recent IDs. It samples 6–10 moves from a histogram of compressed
   training lengths (1.75 times log2 of token count, rounded and clipped).
   Bigram estimates back off to unigrams with eight pseudo-observations.
   Phase and previous-two-motif estimates back off with 16 and 12.
   Blend 75% bigram and 25% contextual probability, multiply by action
   and dialogue likelihoods and raise to 0.55 to temper frequency bias.
   Sample a compatible move, reserving the solution for last. Never
   revisit a motif. A dead end allows resampling with a budget of 256
   expansions. A reminder can bring the original question back into
   dialogue. The decoder samples grammatical particles, reporting verbs
   and transitions, then validates the complete 16–24 pages.
5. Each move supplies an action, scene and optional object override.
   [Canvas](../projects/ai-picture-book/art.mjs) draws cues including
   wind, moon, stream and bird. Page annotations `day:` and `night:`
   change the light from that page onward, including through dialogue.
   The opening can exclude cues or specific events before sampling continues.
   For example, `まち/まち/day!clock` excludes clock scenes and
   `おか!種木待つ,雪木作る` keeps a newly grown or snow-built tree
   from remembering last year's promise. The chick stays grounded until
   the kite ride. The blue flower keeps its color through discovery,
   sniffing and reflection. The decoder keeps the seed count and the
   bird or tree color across consecutive views of the same subject.
   Both sprout openings and the watering event 水種贈る mark the plant
   as `sprout`. Reminders keep that drawing and the next move from 種
   uses the wording after `|`. Both versions have the same page count.
   The apple planting ending excludes sprouts because it needs seeds. In seed
   281 the travelers ask a neighboring flower for directions. The sprout
   blooms only after the child brings back the light.
   Separate cues show five seeds in a star, two fruits between branches
   and the shadow of a tree. Three ants wait on the bank and cross a
   branch. A pond carp joins its kite in the sky on the last page.
   The child's glasses follow the portrait
   throughout よるのめがね. These constraints cover annotated conflicts
   and cannot establish general story coherence. Both resolution pages
   use the specified location (defaulting to the opening) and, where required, daylight,
   night or rain. This lets the child bring flowers back to the snow.
   The worker knows neither the portrait nor the name. The app binds the
   name and draws the same child on every page. The existing five attempts,
   job timer, local speech controls, cancellation and shelf schema still apply.

On 756 held-out tokens (727 transitions), next-motif cross entropy in bits
was 4.0680 unigram, 3.9534 bigram, 4.0284 contextual and 3.8832 blended.
This measures prediction before illustration constraints. The blend was
informed by these results, so this is development evidence, not a blind
test of new plots. The scores do not measure Japanese fluency.

## Reproduce

Run at repository root with Python 3.13.13 (standard library), Node 26.12.1
and the [pinned browser setup](../README.md#build-and-preview-locally).
Only acquisition and dependency installation need the internet. Keep the
private preparation cache outside `projects/`. The export is deterministic.
Change the model filename and worker digest together for future releases.

```sh
cache=$(mktemp -d)
python3 scripts/ai-picture-book/corpus.py fetch "$cache"
python3 scripts/ai-picture-book/train_events.py "$cache"
shasum -a 256 projects/ai-picture-book/story-v4.bin
# ec57070c21d218d5d30e2b03857b28e56ae093f45905379c47cc880490704e99
python3 -m unittest discover -s tests -v
node --test tests/ai-picture-book.test.mjs
node --test tests/gallery.test.mjs
python3 scripts/build_site.py
baseline=$(mktemp -d)
git archive 4d48c1e44879677b29a3e869852f3bbb8035f7f1 projects/ai-picture-book | tar -x -C "$baseline"
node scripts/ai-picture-book/compare.mjs "$baseline" .
python3 scripts/ai-picture-book/audit.py "$cache" "$baseline"
node scripts/ai-picture-book/evaluate.mjs "$baseline"
node scripts/ai-picture-book/evaluate.mjs _site
node scripts/ai-picture-book/evaluate.mjs "$baseline" --heap
node scripts/ai-picture-book/evaluate.mjs _site --heap
node scripts/ai-picture-book/evaluate.mjs _site --narrate
# Overwrites the three contact sheets in docs/
node scripts/ai-picture-book/evaluate.mjs _site --samples
```

## Same-seed audit

The [comparison](../scripts/ai-picture-book/compare.mjs) loads both shipped
assets and their own JS decoders. Each of Mulberry32 seeds 1–64 starts
with empty history and the name そら. No output selection. The
[audit](../scripts/ai-picture-book/audit.py) compares all ordered page
texts without title, directions or page separators, binding the hero and
animal. The normalized comparison also applies NFKC and drops punctuation
and spaces. V3 uses all 25,600 teacher rows. V4 uses every training body.
A direct text match is much less likely by design after rewriting, so also
compare the learned representation and repetition *between* generated books.

| All 64 draws | v3 | v4 |
| --- | ---: | ---: |
| Finished / total attempts | 64 / 65 | 64 / 64 |
| Full training matches, literal / normalized | 53 / 53 | 0 / 0 |
| Different texts, literal / names and punctuation masked | 63 / 61 | 64 / 64 |
| Mean pages, observed range | 19.77, 17–23 | 19.48, 16–24 |
| Characters per page including punctuation | 15–41 | 14–40 |
| Pairs sharing ≥50% / ≥80% of 12-grams | 76 / 23 | 0 / 0 |
| Maximum pair containment | 100% | 43.1% |
| Shared single pages / distinct pages | 269 / 458 | 316 / 595 |
| Shared two-page passages / distinct | 251 / 498 | 194 / 835 |
| Shared four-page passages / distinct | 222 / 541 | 47 / 1,006 |
| Shared six-page passages / distinct | 190 / 557 | 5 / 922 |
| Classified middle pages / total | 1,009 / 1,009 | 991 / 991 |
| Distinct middle sequences, all nine roles | 53 | 64 |
| Distinct sequences, six action roles only | 51 | 64 |
| Pairs within two edits, all roles / actions only | 46 / 111 | 0 / 55 |
| Repeated openings with multiple final lines | 16 / 17 | 0 / 21 |
| Repeated last middle pages with multiple final lines | 2 / 14 | 6 / 10 |
| Opening problems / largest group | 26 / 6 | 38 / 4 |
| Different final lines masking animal | 21 | 38 |
| Settings / animals | 13 / 6 | 7 / 6 |

V3 seed 35 needed a retry. For pairwise overlap, mask both characters
and remove spacing and punctuation. Compare sets of character 12-grams
against the smaller set across all 2,016 pairs. A shared passage is a
run of consecutive normalized pages found in at least two books. A single
page still appears in up to 17 v4 books (13 for v3). The improvement is
strongest over several pages. In a separate stress pass over seeds 1–5,000,
five initial v4 proposals failed, so retaining retries matters. All 145
clockless villages avoided clock cues and chimes. Both closing pages
were dry and sunlit in those books and in all 62 snow-country books,
which returned to ゆきやま. Regression seeds include 10, 58, 214, 367
and 381. All 289 scenes where the town fell asleep showed night and
all 199 morning apple scenes showed daylight. Seed 64 now follows a
sound to a hollow tree. In seed 718 the chick taps its beak and
flies only after riding the kite.

All 105 mid-story sprouting events used a sprout continuation, including
10 with an intervening reminder. In all 107 あおいとけいだい books,
the ordinary dial appeared only on the first page. The opening excludes
`clock` events so the one-o'clock chime cannot reveal the hands on page 3
as it did in seed 1153. Chromium canvas tests check that seed, the ordinary
one-o'clock scene and the stars moving from 10:10 to 10:15 in seed 36.

### What varies in the middle

The training tokenizer's substring rules confuse はずみます with seeing,
こまっています with waiting and とけいって with going. They also missed
643 of 991 v4 middle pages. The previous predicate comparison is withdrawn.
The paired audit now uses [whole-page annotations](../scripts/ai-picture-book/middle-pages.tsv)
made by reading the generated Japanese from both versions. Exclude the
first and last two pages, mask the speakers, remove spaces and strip
optional leading connectives or encouragement. Each of the 740 distinct
texts gets one label for the main event. The audit requires an exact
match and stops on missing, invalid or duplicate annotations. No model
action tags, poses or title IDs enter these sequences.

The shared roles are handling or making something, sharing or helping,
movement, performance or expressive gesture, pausing or sleeping,
transformation, speech or thought, noticing or investigating, and
describing a state. For example, the moon bouncing to a song counts
as performance, a shrinking bubble as change, a troubled tree as state
and the question about the duck's clock as speech. A page can contain
several events. Codex assigned the labels. No independent reader checked
agreement. New output can require fresh annotations.

Collapse neighboring repeats. As a sensitivity check, first remove
speech, observation and description, then collapse. This leaves 609
v3 and 603 v4 action pages before collapsing and an average of 7.69
and 7.13 runs per book afterward. No sequence is empty. Count pairs
within two single-role insertions, deletions or substitutions to see
how much exact uniqueness depends on small changes. This fixed threshold
is sensitive to length. V4 still has 55 similar action pairs. Movement
rose from 119 to 199 pages while direct handling fell from 188 to 102.
The shift includes both the travelers' actions and movement in the scenery.

Inverting the v4 scene vocabulary also gave **64 distinct ordered motif routes**. All 471 adjacent pairs
occur in training, but only 29 of 343 four-motif runs and none of 215
six-motif runs do. No generated route appeared intact even as a subsequence
of consecutive training events.

### Reading the results

The opening count groups books by title as a proxy for the initial problem.
For each repeated opening or repeated page immediately before the payoff,
count groups with more than one final line after the same masking. The
results suggest greater variety in the middle alongside a rigid link
between the opening and ending. The same echo from a pebble in water
leads to playing a flute, helping a chick sing, teaching a leaf to sing
or drumming for flowers (v4 seeds 12, 14, 23 and 56). Sound connects
each scene to its payoff, but the earlier journey can be interchangeable.
These measures cannot establish causal continuity or count distinct themes.

In v3 seeds 2 and 3 the same sleepy train leads to rescuing fish or
repairing a rainbow. V4 binds its endings more tightly. Seeds 1, 16, 22
and 47 all paint the sea. In 1 a petal becomes a whistle and the sea
pours out of a shell. In 16 a bird moves into a nest box the child builds,
gives a seed and the pair eventually sail on a leaf. In 47 footsteps
invite a duet and a sleeping town leads to the moon pulling in the tide.
Seed 16 still shares the flower whistle with 1. A route can wander far
from its original question, especially without a reminder. In seed 4 the
mouse's contest is barely visible during the journey, then resolved by
ducking out of the wind. Different routes are not necessarily different
themes. A goal always has the same payoff, a real loss of flexibility
relative to some v3 openings.

Both models produced short, spaced hiragana pages with consistent names
and paired quotes. The new text avoids direct archaic source language,
but words like はんてい and とうげ can need explanation. The child and
animal stay in the pictures even on pages without a spoken reference to
one of them. One large cue stands in for some more complex scenes. The
examples below show the actual tradeoffs. This is a technical read-through
and automated comparison, with no child testing or independent fluency
or safety rating.

## Browser cost and behavior

Unthrottled **desktop** Apple M4 Max, macOS arm64, headless Chromium
153.0.8010.12 at 412 × 820 CSS pixels on loopback. The [browser probe](../scripts/ai-picture-book/evaluate.mjs)
uses the same synthetic portrait, starts fresh per version and then presses
repeat three times with the app's title history intact. Only the random
stream is fixed. All eight succeeded first try. Times in ms from the
create click. Init includes fetch and verification. Reply includes worker
startup. Complete ends at the last JPEG callback. Read includes first image
decode and two frames. Gap is the longest animation-frame interval.

| Version, seed | Pages | Init | Inference | Reply | Complete | Read | Frames | Gap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| v3 1 | 17 | 3.7 | 16.1 | 30.1 | 303.0 | 399.7 | 23 | 65.0 |
| v3 2 | 21 | 3.3 | 18.4 | 28.2 | 368.7 | 415.7 | 25 | 17.6 |
| v3 3 | 23 | 3.5 | 19.3 | 29.2 | 402.9 | 450.7 | 27 | 18.1 |
| v3 4 | 17 | 3.2 | 15.0 | 23.9 | 302.1 | 349.8 | 21 | 17.8 |
| v4 1 | 24 | 2.8 | 0.7 | 12.7 | 402.8 | 500.0 | 29 | 64.6 |
| v4 2 | 17 | 2.5 | 0.7 | 9.8 | 287.0 | 333.3 | 20 | 17.6 |
| v4 3 | 19 | 2.4 | 0.7 | 9.2 | 319.3 | 366.4 | 22 | 17.3 |
| v4 4 | 16 | 2.4 | 0.8 | 9.1 | 270.1 | 317.1 | 19 | 17.3 |

Model bytes fell from 492,112 to 102,767 uncompressed. The timing and
memory measurements used the 101,352-byte export before the illustration
cue updates. The learned counts stayed identical. A separate idle
document loaded each model with GC before and after. CDP used JS heap
and backing-store deltas were +92,632 and +2,145,499 bytes for v3 and
+429,236 and +11 for v4. This includes any retained response buffer and
object overhead. It approximates model cost outside the worker. The
decoder's numeric estimate alone omits strings and objects. In the actual
app first-book main JS heap deltas were +1,859,188 and +2,649,478 bytes
with precise memory reporting. GC makes repeat deltas noisy. JPEGs totaled
2.00–2.84 MB and 1.99–3.01 MB per book respectively. Neither measurement
captures process peak or native surfaces. More pages still cost more
time despite faster inference. No physical Pixel, throttled CPU or real
network measurement was made.

The normal site build and gallery network checks passed. The built preview
generated, saved and read the samples. A separate v4 run with the context
offline after saving reached おしまい at 24 / 24 in 98.2 seconds via local
speech. Automated checks cover six-page and photographic shelf fixtures,
speech and missing voices, cancellation, failures, retries, name isolation,
and allowed static requests. First use needs access to the site's static
assets. There is no offline install guarantee.

**Post-merge verification pending.** Record the deployed revision and Pages
workflow result after merge. Generate and display a book on the published
demo, verify the model URL and digest, record the result and link follow-up
issues for any defects.

## Complete illustrated examples

The first three independent seeds, fresh document each time. Read across
each row. The final blank slots are outside the book.

### Seed 1 · そらと おおきなえ · 24 pages

![Light, a star ladder, singing petals and a sea spilling from a shell](picture-book-v4-1.jpg)

1. そらと　うさぎは　いちばん　おおきな　ものを　かきに　でかけました。
2. 「この　みちより　ながい　ものって　あるかな」。
3. 「くらくて　あるけない」　うさぎは　たちどまりました。
4. そらは　かがみに　のこった　ゆうひを　さがしました。
5. ほんのり　ひかりが　ともりました。
6. ひかりが　ひとつ　ちかちか。
7. 「まてまて」　そらは　つまさきだちで　おいかけました。
8. あんなに　とおいと　おもっていた　ほしが　すぐ　そこに。
9. そらと　うさぎは　ほしの　はしごを　のぼりました。
10. てっぺんは　しずかな　くもの　うえ。
11. 「この　かみに　はいりきらない　ものが　いいね」　そらが　いいました。
12. くもが　びゅんびゅん　ながれます。
13. 「いそいで　いるんだ」　かぜの　こえが　しました。
14. かぜに　のって　とんできた　わたげに…
15. たねが　ひとつ　ぶらさがっています。
16. 「どんな　いろかな」　たねに　きくと…
17. 「こんな　いろ」　ぱっと　はなが　さきました。
18. はなびらが　ひらりと　おちました。
19. そらが　はなびらを　くちびるに　あてると…
20. ぴるるん。　うさぎも　おどりだす　ふしぎな　おと。
21. おとを　かいがらに　とじこめようと　したら…
22. ざざん。　かいから　うみが　あふれだしました。
23. 「うみだ」　そらは　はしから　はしまで　あおく　ぬりました。
24. かみから　はみだした　なみが　ふたりの　あしを　くすぐりました。

The brush returns after the shell releases the sea. The star ladder is suggested by the night sky. Individual rungs and the finished painting are missing.

### Seed 2 · そらと おおきなかさ · 17 pages

![Rain, a bird following seeds, a flower shop and shelter under a tree](picture-book-v4-2.jpg)

1. あめの　ひに　そらは　かさを　わすれました。
2. 「みんなが　はいれる　かさを　さがそう」　くまも　ぬれています。
3. あめが　つちを　ちょっとだけ　あらいながすと…
4. 「みて」　われめに　たねが　はさまっています。
5. くまが　たねを　てのひらに　ひろげました。
6. とりが　まいおりて　「ひとつ　いただきます」。
7. 「みんなで　はいれる　かさは　どこかな」と、　くまが　いいました。
8. とりが　くびを　かしげて　みつめています。
9. はっぱの　かげに　ちいさな　はな。
10. くまが　はなびらの　ちらばる　ほうへ　かけだしました。
11. ついたのは　はなやが　ならぶ　まち。
12. くまが　まちの　はずれで　たちどまりました。
13. 「みぎに　いこう」　ふたりは　ほそい　みちを　えらびました。
14. ひとやすみ　できる　ところは　ないかな。
15. みちの　そばの　きが　えだを　ひろげました。
16. 「この　きに　きめた」　そらが　みんなを　よびました。
17. はっぱの　かさは　ひろいこと。　したで　おにごっこまで　できました。

The rain and tree support the shelter problem. The houses signal town, but the individual flower shops and the final crowd are missing.

### Seed 3 · そらと かぞえきれないほし · 19 pages

![Counting stars, dreaming, moonlight, blowing leaves and the town rooftops](picture-book-v4-3.jpg)

1. そらと　うさぎは　ほしを　かぞえて　いました。
2. 「どこまで　かぞえたっけ」　ふたりとも　わからなく　なりました。
3. 「くらいところへ　もっていって」　ほしが　いいました。
4. ふたりの　てのひらに　あたたかい　ひかり。
5. まぶしいので　ふたりは　めを　とじました。
6. まぶたの　うらで　ゆめが　はじまります。
7. ゆめの　おわりを　まっていたのは…
8. まくらの　そばの　おつきさまでした。
9. 「ほしを　かぞえる　なかまが　ほしいね」と、　うさぎが　いいました。
10. どこまでも　ついてくる　おつきさま。
11. ふりむくたびに　しろい　みちが　のびます。
12. あしを　とめても　あしおとが　します。
13. とことこ　ことこと。　おとが　おいついて　きました。
14. すると、　そらが　おとに　あわせて　りょうてを　ふりました。
15. みぎから　ひだりから　かぜが　ふいてきます。
16. そして、　かぜが　さらった　ぼうしを　おって…
17. ふたりは　にぎやかな　まちに　つきました。
18. まちに　もどると　そらは　みんなに　たのみました。　「ひとり　ひとつずつね」。
19. みんなが　ひとつ　えらんでも　まだまだ　いっぱい。　つづきは　あした。

The moon, wind and town are visible. The return to town is narrated twice in quick succession, and dividing the stars among neighbors is left to the words.
