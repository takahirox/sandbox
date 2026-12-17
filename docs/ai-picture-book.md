# わたしのえほん

[Open the picture book](../projects/ai-picture-book/index.html) on HTTPS or
localhost. Use the [Sandbox preview](../README.md#build-and-preview-locally)
for local development. The camera and image chooser both lead to an oval
guide. Center one front-facing head including the hair, line up both eyes
with the dotted line, and use the slider to zoom. Drag or use arrow keys
to move the picture. Check the illustrated preview after confirming. Enter a
name, create a 16–24-page book and turn pages with the buttons, arrows or a horizontal
swipe. The repeat button reuses the current portrait and name.
The book logo returns to setup.

## Bedtime read-aloud

Press **よみきかせ** in a new or saved book to start at the current page.
On a spread, the underlined text follows the voice from left to right.
Rotating the screen keeps the same page. **ひとやすみ** pauses and
**つづきから** restarts the interrupted page. Pausing between pages keeps
the next page ready. **とめる**, a manual turn or leaving the reader stops
playback. At the end, **もういちど** starts the book from page one.

The [reader's speech controls](../projects/ai-picture-book/narration.mjs)
use Web Speech synthesis. Opening a book requests the browser's voice list.
Before each page the reader explicitly selects a Japanese
[voice](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisUtterance/voice)
with [`localService`](https://developer.mozilla.org/en-US/docs/Web/API/SpeechSynthesisVoice/localService)
set to true. This relies on the browser and OS to identify local engines.
Only the page text, including any name in it, goes to that voice. There is
no default-voice fallback, speech server, audio storage or additional
model download. The gallery never queries speech APIs.

Voice availability and pronunciation vary by device. If the list is still
loading, tap again later. If needed, install a Japanese offline voice in
the device settings. Reading by hand works throughout. The app keeps one
short utterance at a time at 0.85× speed, with a 750 ms gap between pages.
It stops on a speech error or after 30 seconds without completion. This
limits queued work and memory use. The system synthesizer and keeping the
screen lit still consume battery.

Some [Android browsers](https://github.com/mdn/browser-compat-data/blob/main/api/SpeechSynthesis.json)
end an utterance on native pause, so the app cancels it and remembers the
page. Speech can continue in the background while the browser runs the
voice, events and timers. Locking the screen or switching apps may
interrupt speech or [suspend the page](https://developer.chrome.com/docs/web-platform/page-lifecycle-api).
A browser freeze event pauses playback. Page exit cancels it. There is no
wake lock or guarantee of screen-off playback.

Run `node --test tests/ai-picture-book.test.mjs` for deterministic speech
and reader checks. In a separate headless Chromium 153 check on macOS, a
saved two-page Japanese sample played with the browser context offline.
Both local utterances emitted start and end events and the reader displayed
**おしまい** on page two. This checks the browser integration without rating
voice quality or testing a physical phone.

## Current model for [#96](https://github.com/takahirox/sandbox/issues/96)

A local Transformer writes a whole Japanese narrative before choosing
page turns at punctuation. V8 adapts the [v7 model](picture-book-v7.md)
on longer SimpleStories-JA stories and 152 Aozora Bunko literary works.
See [training, rights, complete examples and evaluation](picture-book-v8.md).
The model can still mix up characters, repeat actions, misread words or
end a story abruptly. Preview the pages before reading aloud. Earlier
versions include the [v6 Transformer](picture-book-v6.md),
[v5 GRU](picture-book-v5.md) and [v4 event model](picture-book-v4.md).

The worker checks the digest of `story-v8.bin` and tries up to eight
proposals. It checks dialogue roles, action order and verb forms before
ranking the surviving books. After ten seconds of inference it returns
the best available complete book at the next proposal boundary.
The main thread inserts the name literally, then draws and encodes one
page at a time. A job can be canceled during inference or between
images. The overall deadline is 45 seconds. No books, name or pictures
go to a server.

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
  bitmap and clears the editing canvas when editing ends. Only the drawing
  parameters and name stay in memory for repeat books, cleared on page exit.
  The worker never receives either. Original files, EXIF, pixel samples and
  drawing parameters are never saved in a book.
- Only **ほんだなに いれる** writes a book. An IndexedDB transaction stores
  its title, each page's text, image description and flattened 960 × 720 JPEG,
  plus a cover entry using the first image. Saving, navigation and narration use
  the actual page count, including a possible single final page on wide
  screens. The shelf holds 12 books with
  at most 512 KiB per image and 6 MiB of page images per new book. Including
  a separate copy of each cover this bounds new image storage at 78 MiB.
  Browser overhead, titles and page text are extra. A full shelf refuses
  insertion. Each delete requires confirmation. Reopening reads the saved
  bytes without invoking
  generation. Browser storage can be blocked, cleared or evicted. Anyone
  sharing this browser profile and scripts on the same origin can potentially
  read saved names and images. Six-page books reopen and narrate unchanged.
  Some early books still include photographic faces. Returning to setup discards an unsaved book.

## Historical v3 longer stories for [#86](https://github.com/takahirox/sandbox/issues/86)

This section describes [the v3 code and weights](https://github.com/takahirox/sandbox/tree/4d48c1e44879677b29a3e869852f3bbb8035f7f1).
Use that revision to reproduce these historical commands and examples.
See the [three complete illustrated books and measurements](picture-book-long.md)
for the same child in different stories, including two takes on a sleepy train.

The [offline teacher](../scripts/ai-picture-book/teacher.py) retains 32
starting situations with two complications and two initial responses each.
It now gives the child time to investigate. For example, when a rainbow
loses its color, the child follows the missing colors into the rain and
finds them inside droplets. The child can paint the rainbow back or turn
the drops into colored bubbles. These decisions have consequences. A
restored bridge can stretch too thin while trying to help a stranded
traveler. Bubbles can reveal a fish whose entire sea is shrinking.

Eighteen developments each branch again. Compatible paths meet at ten
shared situations with alternative resolutions. A child and companion
can dig a channel from a rock pool, for instance, then discover why a
fish still won't leave. Its family needs a wider turn. Each training
row follows one connected path, with variations in phrases, dialogue,
places and companions. The Japanese material is original, written for
this project. No external texts, weights, real names, photos or services
are used. The teacher, art and exported weights are covered by the
[project MIT license](https://github.com/takahirox/sandbox/blob/4d48c1e44879677b29a3e869852f3bbb8035f7f1/projects/ai-picture-book/LICENSE.txt).

### Training and export

[Training](../scripts/ai-picture-book/train_book.py) starts from random
weights and predicts the next token over a whole book. The 25,600 examples
span 16–24 pages, with 14,812 distinct rows including stage directions.
A token groups up to three short Japanese phrases. The last group on
each page includes punctuation, pose, object or effect and location
change. Grouping keeps sequences within 76 tokens including boundaries,
compared with 69 for six pages. This trades some freedom to recombine
individual words for shorter inference and more context per step.

The 1,344-token vocabulary, 64-wide embeddings and 160-unit GRU give
410,880 parameters. The [QGR1 exporter](../scripts/kids-ai-quiz/train.py)
quantizes each weight row to signed int8 with a float32 scale, retaining
float32 biases. I used macOS arm64, Python 3.13.13, seed 86 for Python
and PyTorch, four CPU threads, AdamW at 0.004, batches of 48, gradient
norm clipping at 1 and 3,000 updates. The binary ships ready to use.
Library and CPU differences may change the hash. When changing weights,
update the asset version and worker digest together.

```sh
uv run --no-project --with torch==2.8.0 --with numpy==2.3.2 python scripts/ai-picture-book/train_book.py
shasum -a 256 projects/ai-picture-book/story-v3.bin
# 679cbcf0231b2a634a1092d1cc71a61e7e4183d091975b9daf1969c36bfabcaf
node --test tests/ai-picture-book.test.mjs
```

### From a model draw to a book

The [worker](https://github.com/takahirox/sandbox/blob/4d48c1e44879677b29a3e869852f3bbb8035f7f1/projects/ai-picture-book/worker.mjs) verifies the SHA-256
digest before expanding the weights. The [decoder](https://github.com/takahirox/sandbox/blob/4d48c1e44879677b29a3e869852f3bbb8035f7f1/projects/ai-picture-book/model.mjs)
samples the title, place, companion, text and illustration cues with
temperature 0.85 and a cutoff of 3% of the peak weight. Framing is
sampled independently. One recurrent state spans all page breaks.
The model samples a newline to continue and an end token to finish.
An early stop, unfinished final sentence or continuation after page 24
rejects the proposal. The decoder checks line length, hiragana-centered
text, quotes, supported cues, a named opening and distinct lines. It
uses one companion throughout. There is no prescribed event sequence
at inference. The offline teacher and training rows stay out of the site.

At most eight steps per field, five attempts and a 15-second overall
timer bound each job. The [app](https://github.com/takahirox/sandbox/blob/4d48c1e44879677b29a3e869852f3bbb8035f7f1/projects/ai-picture-book/app.mjs)
binds the name literally. It reuses the [illustrated portrait](picture-book-portraits.md)
on every page. After each [Canvas drawing](https://github.com/takahirox/sandbox/blob/4d48c1e44879677b29a3e869852f3bbb8035f7f1/projects/ai-picture-book/art.mjs)
it yields to asynchronous JPEG encoding at quality 0.85, releases the
canvas and checks for cancellation. The progress bar counts completed
pages. The reader opens once all images are ready, keeping turns, saving
and narration independent of generation. Failed jobs return to setup.

## Historical comparison for [#81](https://github.com/takahirox/sandbox/issues/81)

This section describes versions 1 and 2. For the code, weights, and
reproduction commands in this historical report use
[the six-page revision](https://github.com/takahirox/sandbox/tree/bd6d5f8345adf4d2fe8a4c9fe9df4450739d48ce).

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
   an audience. All art uses local drawing primitives. The [illustrated portrait](picture-book-portraits.md)
   uses colors and proportions extracted once from the aligned crop. The same
   child wears a yellow hood throughout, with expressions that follow the
   generated pose and effect.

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
git archive e62c1f8070440173ab035c5cb3a432f656bf0699 projects/ai-picture-book | tar -x -C "$baseline"
node scripts/ai-picture-book/compare.mjs "$baseline" .
node scripts/ai-picture-book/evaluate.mjs "$baseline"
node scripts/ai-picture-book/evaluate.mjs
# Optional, overwrites the four contact sheets below.
node scripts/ai-picture-book/evaluate.mjs --samples
```

## How different were the stories?

The v1 baseline is `e62c1f8` (after #82). Both versions use the same
illustrated portrait system. The v1 story model and sampler are unchanged
from `2fc6b43`. The [comparison](../scripts/ai-picture-book/compare.mjs) runs each revision's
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
render in reading order, across each row. All four use the top-left
[fictional portrait](../scripts/ai-picture-book/portraits.jpg) and the name
そら. The child keeps the same dark bob and bangs across all 24 pages.
In seed 2 the mouth opens for the performance, turns down at the forgotten
line and smiles as the drum appears. Sample capture fixes only the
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
can miss props, bubbles can overlap the companion's face and the two central
figures often stay in similar positions.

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
| Seven JS modules, uncompressed | 44,925 | 55,773 |
| Retained numeric arrays in worker | 304,616 | 1,525,008 |
| Six JPEGs per book | 947,963–996,058 | 929,500–996,672 |

The model costs roughly 334 KB more to transfer and 1.22 MB more in expanded
weights and scratch space. One 960 × 720 RGBA surface is about 2.64 MiB.
With Chromium's `--enable-precise-memory-info`, the main page's reported
JS heap grew by 1.56 MiB for v1 and 1.47 MiB for v2 from just before portrait
confirmation through the first book. Repeat draws added 0.21–0.34 MiB and
0.15–0.36 MiB respectively per draw. These snapshots include instrumentation
and temporary allocations subject to garbage collection. They exclude the
worker and native image surfaces. Process peak memory was not measured.

All times are milliseconds. After file decode, confirming the portrait and
drawing the preview took 2.2 ms for v1 and 2.3 ms for v2. The table starts
separately at book creation. Init includes fetch, digest and expansion.
Inference includes generation and parsing. Reply includes worker startup
and messaging from the click. Complete runs through encoding page six.
First read includes first-image decode and two animation frames after
opening the reader, an upper estimate. The last two columns measure
animation frames and the longest gap while waiting.

| Run | Init | Inference | Reply | Complete | First read | Frames | Max gap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| v1 cold | 1.9 | 7.9 | 13.9 | 105.1 | 151.8 | 9 | 18.9 |
| v1 repeat | 1.4 | 8.0 | 13.0 | 104.0 | 150.2 | 9 | 18.2 |
| v1 repeat | 1.4 | 8.3 | 13.2 | 103.1 | 149.9 | 9 | 18.2 |
| v1 repeat | 1.3 | 8.0 | 12.8 | 103.4 | 150.3 | 9 | 19.1 |
| v2 cold | 3.1 | 15.3 | 22.4 | 120.2 | 166.7 | 10 | 17.3 |
| v2 repeat | 2.6 | 14.8 | 21.1 | 119.9 | 166.7 | 10 | 17.4 |
| v2 repeat | 2.6 | 14.7 | 20.9 | 120.1 | 166.7 | 10 | 17.5 |
| v2 repeat | 2.7 | 15.0 | 21.2 | 120.1 | 166.7 | 10 | 17.4 |

Inference roughly doubled here. Drawing and encoding still dominated
whole-book latency and frames continued throughout. Four runs per version
give a rough cost comparison, with no guarantee for slower devices.
