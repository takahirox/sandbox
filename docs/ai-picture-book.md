# わたしのえほん

[Open the picture book](../projects/ai-picture-book/index.html) on HTTPS or
localhost. Use the [Sandbox preview](../README.md#build-and-preview-locally)
for local development. The camera and image chooser both lead to a circular
crop guide. Drag or use arrow keys to center the face and adjust the slider
to zoom. Enter a name, create a book and turn pages with the buttons, arrows
or a horizontal swipe. The repeat button reuses the current portrait and name.
The book logo returns to setup.

## What changed for [#81](https://github.com/takahirox/sandbox/issues/81)

In the [first version](https://github.com/takahirox/sandbox/blob/2fc6b43021b5c93e1c7ba84c6a90e7d35a75e340/docs/ai-picture-book.md)
a child always met a friend, played out one of eight situations and said
goodbye at sunset. Two of those situations even shared the same activities.
The header committed the book to one prop. A 229-token vocabulary gave the
96-unit GRU few other events to combine and the parser rejected every other
ending. Increasing randomness alone would still leave those limits in place.

### Training material and model

[TinyStories, section 2](https://arxiv.org/html/2305.07759v2#S2) describes
diversifying synthetic English stories through vocabulary and narrative
features such as dialogue and twists. For this Japanese reader, I used an
original, offline [teacher](../scripts/ai-picture-book/teacher.py). Writing
short Japanese phrases with explicit visual cues allows direct review of
readability, gentle conflicts, physical actions and drawable outcomes.
No external story text, translations, downloaded weights, real photos, names,
paid services or online teacher calls went into training. The code, synthetic
material, illustrations and weights are [MIT licensed](../projects/ai-picture-book/LICENSE.txt).

The teacher pairs 32 openings with alternate complications and two possible
responses each. The responses connect to 18 pools of consequences. For
example, a nervous performer can switch to shadow play or start drumming.
The drum can lead to conducting, a game with silence or keeping sound in a
shell. Making an instrument out of hard bread can also lead into those
musical outcomes. There are independent phrase, dialogue, setting, companion
and composition choices. Situations range from sharing a last apple to
delivering a letter underwater or showing spring to a snowman. I checked
that alternatives can follow the preceding events, kept risky actions out
and used ellipses for some page-turn reveals. The teacher and its links
stay outside the published site.

The [training script](../scripts/ai-picture-book/train_book.py) produced
25,600 rows, 25,527 distinct **including stage directions**. Each row is one
six-page sequence. Short Japanese phrases preserve particles, punctuation
and word boundaries while keeping the longest training sequence to 69 tokens.
The 1,202-token vocabulary also covers titles, references and scene commands.
A single 160-unit GRU with 64-wide embeddings learns the next token over
the whole book, starting from random weights. This gives 378,930 parameters
versus 75,253 in v1. It keeps the existing CPU runtime and [row-wise int8
export](../scripts/kids-ai-quiz/train.py) with float32 scales and biases.
An earlier 1,063-token trial had just one complication per opening and
60 distinct texts on the same draws. I chose the expanded teacher for the
extra motivations, better page breaks and broader sampled actions.

### Browser path

1. The [worker](../projects/ai-picture-book/worker.mjs) fetches and verifies
   the versioned binary and expands the weights once per job.
2. The [decoder](../projects/ai-picture-book/model.mjs) starts with zero
   recurrent state. It samples a title, initial place and companion, then
   six lines of phrases and stage directions. Each page predicts its text,
   punctuation, pose paired with an effect or object, location change or
   continuation, and framing. State carries across page breaks. Sampling
   uses temperature 0.85 and drops weights below 3% of the peak. The only
   history adjustment excludes the last six successful title token IDs
   from the first draw. The tab forgets these numbers on page exit.
3. The decoder checks up to 20 steps per field, seven complete fields,
   supported scene values, 7–52 characters per line before name insertion,
   hiragana-centered text, paired quotes, a named opening, distinct pages
   and a finished last sentence. It binds the same companion throughout.
   A job gets five attempts and a 15-second overall timeout. An error offers
   retry from setup. There is no story lookup or emergency sample.
4. The [reader](../projects/ai-picture-book/app.mjs) binds the child's name
   as literal text in the title and at each hero reference. It paints and
   encodes one page at a time, yields between JPEGs and checks for cancellation
   before continuing. The [Canvas renderer](../projects/ai-picture-book/art.mjs)
   supports 13 settings, six companions, 16 individually sampled props and
   18 other cues. A few words add secondary details such as a whale or
   an audience. All art uses local drawing primitives. The portrait remains
   a manually aligned cutout in the same hood.

## Local data and limits

- Only same-project static assets are requested. The worker receives only
  up to six recent title token numbers. It fetches the versioned model,
  checks its SHA-256 and terminates after inference or cancellation. There are no user uploads, remote voices,
  accounts, analytics, or cloud recovery. The gallery uses two fixed, inert
  synthetic pages without starting a worker or opening storage.
- Camera tracks stop on capture, cancel, exit or hiding the live preview,
  including late grants. File input accepts JPEG, PNG and WebP up to 20 MiB,
  with a 50-megapixel check **after** decode. Very large inputs can still
  strain the browser decoder. The app clears the file input and closes the
  bitmap when editing ends. A 256 × 256 crop and name stay in memory for
  repeat books and are cleared on page exit. Original files, EXIF and
  separate biometric records are never saved.
- Only **ほんだなに いれる** writes a book. An IndexedDB transaction stores
  its title, six texts, image descriptions and six flattened 960 × 720 JPEGs,
  plus a cover entry using the first image. The shelf holds 12 books with
  at most 512 KiB per image. A full shelf refuses insertion. Each delete
  requires confirmation. Reopening reads the saved bytes without invoking
  generation. Browser storage can be blocked, cleared or evicted. Anyone
  sharing this browser profile and scripts on the same origin can potentially
  read saved names and faces. Leaving an unsaved book discards it.

## Reproduction

Use the [local development setup](../README.md#build-and-preview-locally).
The binary is ready to use. Only retraining needs Python packages. I used
Python 3.13.13 on macOS arm64, seed 81 for Python and PyTorch, four CPU
threads, AdamW at 0.004, batch 48, gradient norm clipping at 1 and 3,000
updates. Two training runs here produced the same SHA-256. Different CPU
or library versions may vary. Update the versioned asset and worker digest
together when publishing new weights.

```sh
uv run --no-project --with torch==2.8.0 --with numpy==2.3.2 python scripts/ai-picture-book/train_book.py
shasum -a 256 projects/ai-picture-book/story-v2.bin
# 7aa0ea5bef3d9201fa6a653ea104e84131b9188ee7ee3da26a7d33f8fac1bc19
node --test tests/ai-picture-book.test.mjs

# Extract just the old static project outside the published tree.
baseline=$(mktemp -d)
git archive 2fc6b43021b5c93e1c7ba84c6a90e7d35a75e340 projects/ai-picture-book | tar -x -C "$baseline"
node scripts/ai-picture-book/compare.mjs "$baseline" .
node scripts/ai-picture-book/evaluate.mjs "$baseline"
node scripts/ai-picture-book/evaluate.mjs
# Optional, overwrites the four contact sheets below.
node scripts/ai-picture-book/evaluate.mjs --samples
```

## How different were the stories?

The [comparison](../scripts/ai-picture-book/compare.mjs) runs each revision's
actual JavaScript sampler, parser and binary with independent Mulberry32
streams seeded 1–64 and the same synthetic reader そら. No recent history,
reranking or cherry-picking. Both accepted 64 of 64 first proposals. The
[tests](../tests/ai-picture-book.test.mjs) separately exercise repeat
generation, rejection, retries, cancellation, renderer coverage, camera
cleanup, storage compatibility, network boundaries and gallery isolation.

| Observed across 64 draws | v1 | v2 |
| --- | ---: | ---: |
| Different six-page texts | 64 | 62 |
| Starting situations | 8 | 29 |
| Largest group sharing a start | 11 | 5 |
| Situation and response combinations | 13 | 35 |
| Effect sequences on pages 2–5 | 14 | 31 |
| Settings used / companion species | 6 / 6 | 13 / 6 |
| Final lines after masking companion | 4 | 29 |
| Last-page effects / locations | 1 / 6 | 9 / 13 |
| Sunsets on the last page | 64 | 5 |

These are proxies. I grouped v1 by the page-two conflict and page-four
event, where its branches separate. In v2 each title identifies an opening.
I grouped responses by page-three action after removing the animal and two
optional exclamations. This counts two different ways of helping the same
friend separately. It can miss differences later in the book and count
related ideas twice. The effect measure collapses all individual props to
one category and ignores framing. Neither metric can judge storytelling.

Reading the outputs helps interpret the counts. In v1 seeds 2 and 3 both
find and return a bear's missing object, with different destinations and
words. Eleven books used that search and eleven entered a friend's dream.
In v2 the child can be a conductor, inventor, performer, mail carrier or
someone learning to share. The companion can prompt the problem, assist,
become an audience or propose a game. In seed 2 the child helps a fox
through a forgotten line by switching to rhythm. In seed 38 the child
responds to the same problem with silent shadow theatre and a guessing game.
In seeds 5 and 8 different reasons for boarding a train still lead to
the same seashell echo at the beach.

Both versions favor short, spaced hiragana and playful sound effects.
In this sample v1 lines spanned 14–35 characters and v2 15–38 with そら.
I found gentle conflicts and no hostile language in the reviewed examples.
Some words such as しきしゃ may need an adult's help. The name そら can
also mean sky. This is a technical read-through with synthetic input.
There was no child testing, independent language rating or held-out
generalization test.

### Complete examples

Each numbered line is one page. The v2 sheets show the actual browser
render in reading order, across each row. Sample capture fixes only the
worker's random stream and starts each book in a fresh document.

**v1 seed 2 · そらと くま**

1. よくはれたひ、　そらは　もりで　くまに　あいました。
2. 「ほしが　ないよ」　くまが　きょろきょろ。
3. ふたりは　おかまで　かけていきました。
4. 「あっ、ほしだ」　そらが　みつけました。
5. 「はい、どうぞ」　くまは　にっこり。
6. そらと　くまは　なかよく　おうちへ　かえりました。

**v2 seed 2 · そらと はじめてのぶたい**

1. きょうは　そらと　きつねの　はっぴょうかい。
2. あれっ。　きつねが　せりふを　わすれて　しまいました。
3. そらは　たいこで　とん、ととん。
4. きつねも　あしで　とん、ととん。　りずむが　そろいました。
5. おとに　つられて　おきゃくが　ぞろぞろ。
6. 「つぎは　みんなの　ばん」　そらは　しきしゃです。

![A drum rescues the performance and an audience gathers](picture-book-1.jpg)

**v2 seed 17 · そらと ねぼすけれっしゃ**

1. しゃしょうの　そらが　「しゅっぱつ　しんこう」。
2. 「まだ　ほしを　みていたい」　れっしゃは　ゆめから　さめません。
3. そらは　たぬきと　すずを　ならしました。
4. ぽおっ。　めを　さました　れっしゃが　はしりだしました。
5. がたん　ごとん。　ゆきやまに　つきました。
6. そらは　ゆきだるまを　しょくどうしゃに　ごしょうたい。

![Station, bell, mountain journey and a snowman](picture-book-2.jpg)

**v2 seed 23 · そらと うみのゆうびん**

1. そらは　うみの　ゆうびんやさん。
2. たぬきから　くじらに　たんじょうびの　しょうたいじょう。　なみは　たかいぞ。
3. そらは　あわに　てがみを　いれて　ぷうっ。
4. うみの　そこまで　ひとっとび。　くじらに　わたせました。
5. おや。　もう　おへんじが　きています。
6. すずが　ひとつ。　ふると　「ありがとう」。

![The invitation travels by bubble to a whale and a bell comes back](picture-book-3.jpg)

**v2 seed 43 · そらと ゆきだるまのねがい**

1. そらと　くまが　ゆきだるまを　つくると…
2. 「はるには　とけちゃうのかな」　ゆきだるまは　はるを　しりません。
3. そらは　はるの　えほんを　ひらきました。
4. ぺーじが　はるに　つながる　とびらに　なりました。
5. とびらから　はるの　かぜが　そよそよ。
6. 「いい　におい」　ゆきだるまは　そっと　めを　とじました。

![A book becomes a doorway and a snowman smells spring](picture-book-4.jpg)

### Where it falls short

**v2 seeds 10 and 11 · そらと しずかなきょうそう** repeated the same text.

1. そらと　たぬきの　かけっこが　はじまりました。
2. すやすや。　こりすの　おやこが　みちで　ねむっています。
3. そらは　そろりと　とおまわり。
4. 「しずかに　はしれた　ほうが　かちだよ」　そらの　あいずで　ようい。
5. そらは　わざと　ゆっくり　あるきました。
6. 「びりも　いいな」　みちばたの　はなを　みつけたのは　そらだけ。

The race changes from quietest to slowest rather abruptly. The drawing
shows one sleeping squirrel for a family. Seeds 15 and 63 also duplicated
an entire story about a book leading into a bakery. The tab's title memory
prevents immediate repeats of those openings while active. Related stories
can share endings even within that window. The model readily reproduces
learned passages and has a finite vocabulary. It can still splice phrases
badly or lose the thread. The parser checks form and references and cannot
guarantee semantic coherence, safety or novelty.

The invitation, whale and bell follow seed 23 well. In seed 17 the train
looks much the same asleep and awake and the last picture shows the invited
snowman without the dining car. The snowman's closed eyes in seed 43 convey
the ending, though the flower alone stands in for a spring breeze. Hands
can miss props, bubbles can overlap faces and the two central figures often
stay in similar positions.

## Browser cost

The [benchmark](../scripts/ai-picture-book/evaluate.mjs) uses the same
[synthetic portrait](../scripts/ai-picture-book/sample.mjs) and name on
loopback HTTP in unthrottled headless Chromium 153.0.8010.12, macOS arm64,
Apple M4 Max, 412 × 820 CSS pixels. These are **desktop** observations.
Physical Pixel 7a performance and real network transfer time are unknown.
Each revision starts in a fresh browser, then uses the repeat button three
times. These timing draws use normal randomness and a new worker per book.
All eight succeeded on the first attempt.

| Static bytes or estimated allocation | v1 | v2 |
| --- | ---: | ---: |
| Binary, uncompressed | 84,349 | 418,453 |
| Six JS modules, uncompressed | 33,857 | 45,083 |
| Retained numeric arrays in worker | 304,616 | 1,525,008 |
| Six JPEGs per book | 972,172–998,567 | 918,878–1,006,776 |

The model costs roughly 334 KB more to transfer and 1.22 MB more in expanded
weights and scratch space. One 960 × 720 RGBA surface is about 2.64 MiB.
These figures exclude browser overhead, the fetched buffer, JS objects,
image decoding and garbage collection. Process peak memory was not measured.

All times are milliseconds. Init includes fetch, digest and expansion.
Inference includes generation and parsing. Reply includes worker startup
and messaging from the click. Complete runs through encoding page six.
First read includes first-image decode and two animation frames after
opening the reader, an upper estimate. The last two columns measure
animation frames and the longest gap while waiting.

| Run | Init | Inference | Reply | Complete | First read | Frames | Max gap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| v1 cold | 2.4 | 8.1 | 14.7 | 110.5 | 158.6 | 10 | 18.7 |
| v1 repeat | 1.6 | 7.7 | 12.8 | 103.7 | 151.8 | 9 | 19.3 |
| v1 repeat | 1.3 | 7.7 | 12.5 | 103.1 | 150.8 | 9 | 19.1 |
| v1 repeat | 1.4 | 8.8 | 13.6 | 102.7 | 151.3 | 9 | 18.6 |
| v2 cold | 3.2 | 16.1 | 23.6 | 127.0 | 174.1 | 11 | 18.2 |
| v2 repeat | 2.8 | 14.8 | 21.8 | 121.3 | 168.5 | 10 | 18.3 |
| v2 repeat | 2.6 | 15.3 | 21.6 | 120.3 | 165.9 | 10 | 18.0 |
| v2 repeat | 2.8 | 15.5 | 21.8 | 118.1 | 166.4 | 10 | 18.2 |

Inference roughly doubled here. Drawing and encoding still dominated
whole-book latency and frames continued throughout. Four runs per version
give a rough cost comparison, with no guarantee for slower devices.
