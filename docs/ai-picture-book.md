# わたしのえほん

[Open the picture book](../projects/ai-picture-book/index.html) on HTTPS or
localhost. Use the [Sandbox preview](../README.md#build-and-preview-locally)
for local development. The camera and image chooser both lead to an oval
guide. Center one front-facing head including the hair, line up both eyes
with the dotted line, and use the slider to zoom. Drag or use arrow keys
to move the picture. Check the illustrated preview after confirming. Enter a
name, create a book and turn pages with the buttons, arrows or a horizontal
swipe. The repeat button reuses the current portrait and name.
The book logo returns to setup.

## What generates the book

[Issue #78](https://github.com/takahirox/sandbox/issues/78) asks how far a
small, fully local generator can go. [TinyStories](https://arxiv.org/abs/2305.07759)
inspired the limited vocabulary and synthetic curriculum. The
[gated recurrent architecture](https://arxiv.org/abs/1406.1078) already used in
[Sandbox's quiz](kids-ai-quiz.md) keeps state small across six pages and runs
with plain CPU matrix multiplies in a module worker. Both papers informed the
design. All training sentences and artwork originate in this repository.

The [teacher](../scripts/ai-picture-book/train_book.py) creates 16,000 examples
(15,999 distinct rows) from eight situation families with branches, alternate
actions, dialogue and outcomes. Examples include finding a friend's missing
treasure, growing an unexpected crop, flying in bubbles and making music in
the rain. It varies two locations, a companion, a prop and each scene's
composition. The teacher runs only during training. It never takes personal
data. The app ships no training rows.

Each training sequence starts with location, destination, animal and object
tokens. Each of six newline-delimited pages contains a number, location
reference, pose, effect, framing and Japanese words. Spaces delimit training
tokens and an underscore represents a visible space. Repeated entities use
references such as `$H` for the hero and `$F` for the animal. This lets the
model produce grammatical text before it knows any child's name.

A single 96-unit GRU with 48-wide embeddings and a 229-token vocabulary
learns next-token prediction from scratch (75,253 parameters). The
[decoder](../projects/ai-picture-book/model.mjs) samples every field with
temperature 0.85, excluding tokens below 3% of peak probability. It checks
the seven fields, page sequence, known scene values, bounded Japanese text
and references, distinct pages and a sunset ending. Each field gets at most
32 steps. A book gets five attempts and a 15-second overall deadline.
The main thread inserts the name as literal text. A failed integrity check,
timeout or exhausted sampler offers retry from setup. No sample story takes
its place.

The [Canvas renderer](../projects/ai-picture-book/art.mjs) layers original
shapes for the environment, character bodies, animal features, props and
effects. Each generated framing changes scale or side. The same illustrated
child wears a yellow hood and red scarf throughout. Expressions follow the
generated pose and effect. Hands can miss props,
effects may overlap characters and similar poses can make consecutive pages
look alike. The model has a finite vocabulary, six environments, six animals
and six props. It can repeat familiar story beats, especially greetings and
endings. It cannot invent arbitrary new drawable objects.

## Local data and limits

- Only same-project static assets are requested. The worker receives a start
  signal. It fetches the versioned model, checks its SHA-256, and terminates
  after inference or cancellation. There are no user uploads, remote voices,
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
  its title, six texts, image descriptions and six flattened 960 × 720 JPEGs,
  plus a cover entry using the first image. The shelf holds 12 books with
  at most 512 KiB per image. A full shelf refuses insertion. Each delete
  requires confirmation. Reopening reads the saved bytes without invoking
  generation. Browser storage can be blocked, cleared or evicted. Anyone
  sharing this browser profile and scripts on the same origin can potentially
  read saved names and images. Older books still include photographic faces.
  They reopen unchanged. Returning to setup discards an unsaved book.

## Reproduce

Run from the repository root with the Playwright setup in the README. Only
the first two commands are needed to retrain. The committed weights are
ready for static deployment. The training run used Python 3.13.13 on arm64,
four CPU threads, seed 78 for Python and PyTorch, AdamW at 0.004, batch 48,
gradient clipping at 1 and 2,500 steps. The shared
[trainer and exporter](../scripts/kids-ai-quiz/train.py) quantize each matrix
row to signed int8 with a float scale. Biases stay float32. The project code,
original synthetic data generator, generated data, art and weights are
[MIT licensed](../projects/ai-picture-book/LICENSE.txt).

```sh
uv run --no-project --with torch==2.8.0 --with numpy==2.3.2 python scripts/ai-picture-book/train_book.py
shasum -a 256 projects/ai-picture-book/story-v1.bin
node --test tests/ai-picture-book.test.mjs
node scripts/ai-picture-book/evaluate.mjs
```

Published artifact SHA-256 is
`afcb1cbea419bf4add97d7e5414eb60cd7437f2aa256e4b2bc2304f8817df3c6`.
Numerical results may differ across CPU and library versions. When publishing
new weights, version the filename and update the worker digest in tandem.
The test uses seed 78 and the actual binary. Across 64 proposals all passed
the parser, with 64 unique text sequences and 12 different effect sequences.
Browser tests also corrupt the weights and stall the worker to exercise
failure, timeout and cancellation.

## Illustrated portraits

[Issue #80](https://github.com/takahirox/sandbox/issues/80) replaces the
fixed photographic face. The camera preview and capture are mirrored.
[The portrait comparison](picture-book-portraits.md) includes the technique,
limitations, before and after pages, current measurements and reproduction
commands.

## Original browser runs for issue #78

The rest of this document records the original photo-cutout release. Its
benchmark, sizes and sample sheets predate the illustrated portraits.

Measured on an Apple M4 Max with 64 GiB RAM, macOS arm64, Playwright headless
Chromium 153.0.8010.12, 412 × 820 CSS pixels, loopback HTTP, no throttling.
This is a desktop measurement. Real Pixel 7a performance remains unknown.
The original benchmark submitted the same synthetic face and
name そら each time. The viewport has one visible page. The first run starts
in a fresh context. Subsequent runs reuse the tab and create a fresh worker each time.
The server provides no explicit long-lived cache policy, so repeats include
any local refetch cost. No external network latency was simulated.

Uncompressed model size is 84,349 bytes. The six JavaScript modules total
33,857 bytes including the 7,764-byte worker and decoder. HTML and CSS add
10,897 bytes. The worker expands weights, state and scratch arrays to 304,616
bytes. A single RGBA drawing surface is about 2.64 MiB. Six encoded pages
totaled 956,437–1,011,345 bytes per book. These are allocation estimates.
They exclude browser, compositor, photo decoding, JS objects and garbage
collection overhead. Process peak memory was not measured.

All times below are milliseconds. Init covers fetch, hash and loading in the
worker. Model covers all sampled fields and verification. Worker reply also
includes worker startup and messaging from the click. Complete is click to
the final JPEG. First read is click through image decode and two animation
frames, an upper estimate for first visible text and picture. The reader
opens once all six pages are ready.

| Run | Init | Model | Worker reply | Complete | First read | Frames | Largest frame gap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| 1, cold | 2.6 | 8.5 | 16.6 | 111.2 | 158.7 | 10 | 19.6 |
| 2 | 1.5 | 8.1 | 13.2 | 103.3 | 148.9 | 9 | 18.9 |
| 3 | 1.4 | 7.8 | 12.8 | 103.4 | 149.9 | 9 | 19.2 |
| 4 | 1.5 | 6.8 | 11.9 | 103.1 | 150.0 | 9 | 17.3 |

The header took 0.8–1.0 ms. The model predicts text and scene jointly.
Rendering includes drawing and asynchronous JPEG encoding, measured
between successive callbacks beginning at the worker reply.

| Run | Text + scene, pages 1 through 6 (ms) | Render + encode, pages 1 through 6 (ms) |
| --- | --- | --- |
| 1 | 1.6, 0.9, 1.1, 1.3, 0.9, 1.2 | 12.1, 15.7, 17.7, 15.8, 17.7, 15.6 |
| 2 | 1.6, 1.3, 1.1, 1.2, 1.0, 1.0 | 9.5, 13.8, 15.8, 17.4, 16.2, 17.4 |
| 3 | 1.5, 1.1, 0.9, 0.9, 1.0, 1.2 | 10.1, 13.8, 16.6, 16.8, 16.5, 16.8 |
| 4 | 1.3, 0.9, 0.8, 0.9, 0.8, 1.0 | 8.1, 16.5, 16.9, 16.6, 16.7, 16.4 |

All four books succeeded on the first attempt. Frames continued throughout
generation. Serial drawing and encoding dominated elapsed time, while
keeping only one active drawing surface and yielding between pages.
On a slower phone the first useful comparison would be the time spent
drawing versus encoding. Progressive display could shorten the wait for
page one at the cost of handling partial books.

## Sample review

The contact sheets follow reading order, left to right across each row.

**1 · The bear's apple.** The bear loses an apple at the beach. The child
runs to a flower field, finds it and hands it back. The clear search and
return work well with the short sentences. Page four reads
「あっ、りんごだ」　そらが　みつけました。 The apple floats in plain sight.

![Beach, search, apple and return](picture-book-1.jpg)

**2 · Flying with a fox.** The fox wants to fly. The child sings a magic song,
bubbles lift them to a flower field and they smile together. The fourth page
reads ぷかぷか。　しゃぼんだまと　いっしょに　うかびました。
The notes and tilted poses follow the action. Using そら for both the child's
name and the sky can be ambiguous.

![Fox, song, bubbles and flight](picture-book-2.jpg)

**3 · The tanuki's wish.** The tanuki sighs, the child jumps, and the two
fly in bubbles to a snowy mountain. 「とべたよ」　もう　ゆきやまです。
The transition is more abrupt here. The wish is implied and the flight
resembles book two despite the different cause and destination.

![Tanuki over flowers and a snowy mountain](picture-book-3.jpg)

**4 · A missing hat.** 「ぼうしが　ないよ」　くまが　きょろきょろ。
The lost-object arc and locations repeat book one with a different prop,
framing and dialogue. The wave at sunset fits the farewell.

![Bear finding a hat](picture-book-4.jpg)

The blue cap, face crop, scarf and coat remain consistent throughout. These
examples use brief hiragana sentences, familiar sounds and gentle problems
with friendly resolutions. They cover two broad plots in four draws. The
sample illustrates both meaningful variation and repetition. This was a
technical review with synthetic input. Child playtesting and owner feedback
on Pixel 7a remain future work after deployment.
