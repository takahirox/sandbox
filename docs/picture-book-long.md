# Longer picture books · evaluation for [#86](https://github.com/takahirox/sandbox/issues/86)

The new [local model](ai-picture-book.md) averaged **19.77 pages** across
64 independent draws. All 64 books finished, one after a retry. On the
desktop used here the first page was readable in 351–449 ms. A 17-page
book took 76 seconds to read aloud, well short of the suggested 3–5
minutes. Length and speech speed both matter. The reader still uses the
same voice settings and pauses.

## Complete browser examples

These are the first three independent draws. Each uses そら and the
top-left [fictional portrait](../scripts/ai-picture-book/portraits.jpg).
Read the pictures across each row from left to right. Blank spaces at
the end of a sheet are outside the book. The sheets use the JPEGs in the
reader. The numbered text below each sheet comes from the same worker run.

### Seed 1 · そらと つきのおみせ · 17 pages

![A moon shop, concert and a shell singing a lullaby](picture-book-long-1.jpg)

1. そらが　つきに　おみせを　ひらきました。
2. 「おかねが　ないの」　はじめての　おきゃくは　くまです。
3. りんごと　ほしを　かわるがわる　みています。
4. 「きみの　すてきな　ところを　みせて」。
5. 「うたで　かえるよ」　そらは　りんごを　どうぞ。
6. くまの　うたに　つきが　あわせて　はずみます。
7. おとに　つられて　おきゃくが　ぞろぞろ。
8. くまは　たいこを　ぽこぽこ。　みんなも　どんどん。
9. 「しずかに。　ちいさな　おとも　きこうよ」。
10. そらが　てを　あげると　ぴたっと　しずかに　なりました。
11. しんと　した　なかで　ちりちり　かすかな　おと。
12. そらが　たどると　うたっていたのは　かいがら。
13. くまが　かいを　りょうてで　つつむと　うたが　はっきり　きこえます。
14. 「ららら、ららら」　さいごの　ひとつが　たりません。
15. そらが　ちいさく　「ら」と　つけたしました。
16. うたが　おわると　かいの　おくから　すうすう　ねいき。
17. 「おやすみ」　ふたりも　うたに　つつまれて　すやすや。

The bear's song pays for the apple, attracts a crowd and almost
drowns out a quieter singer. The child listens for its voice and
contributes the missing note. The moon setting, bear and child stay
recognizable. The drum, audience and shell appear in sequence, though
the opening has few visual clues that this is a shop.

### Seed 2 · そらと ねぼすけれっしゃ · 21 pages

![The dream train, cloud window and a family of fish escaping a tide pool](picture-book-long-2.jpg)

1. しゃしょうの　そらが　「しゅっぱつ　しんこう」。
2. ぐうぐう。　れっしゃは　まだ　ゆめの　なかです。
3. まどの　なかには　ほしぞらが　ひろがっています。
4. 「ゆめの　なかまで　あいずを　おくろう」。
5. 「いっしょに　ねよう」　そらも　きつねも　すやすや。
6. ゆめの　なかで　れっしゃが　そらを　とびました。
7. ふたりの　したを　ちいさな　くもが　ながれます。
8. 「どっちに　いけば　もどれるの」　あたりは　まっしろ。
9. そらは　くもに　まるい　まどを　あけました。
10. まどから　みえたのは　あおい　うみ。　きらきら　なにかが　ひかります。
11. 「ほしが　うみに　おちたのかな」。
12. そらは　くもの　まどから　ひかりの　ほうへ。
13. ひかって　いたのは　しおだまりで　はねる　さかなでした。
14. いわの　むこうは　ひろい　うみ。　でも　さかなは　こえられません。
15. そらは　かいがらで　すなを　ほりました。
16. きつねも　うみの　ほうから　ほりすすみます。
17. ちょろちょろ。　ふたつの　みぞが　つながって　みずが　はしりました。
18. さかなは　まだ　いわの　かげ。　みちが　せまいのかな。
19. そらが　まがりかどを　ひろげて　あげると…
20. すいすい。　あとから　ちいさな　さかなも　ぞろぞろ。
21. 「いっしょに　いきたかったんだね」　みんな　うみに　かえれました。

A reflection seen through a cloud window turns out to be a stranded
fish. Digging a channel together seems to solve the problem. Widening
the bend reveals the little fish waiting behind it. The pool, stones
and new waterway help explain the solution. The train fades from the
story once the pair enter the dream. We never see them wake up.

### Seed 3 · そらと ねぼすけれっしゃ · 19 pages

![A second train dream and a broken rainbow repaired with two brushes](picture-book-long-3.jpg)

1. しゃしょうの　そらが　「しゅっぱつ　しんこう」。
2. 「まだ　ほしを　みていたい」　れっしゃは　ゆめから　さめません。
3. まどの　なかには　ほしぞらが　ひろがっています。
4. 「ゆめの　なかまで　あいずを　おくろう」。
5. 「いっしょに　ねよう」　そらも　くまも　すやすや。
6. ゆめの　なかで　れっしゃが　そらを　とびました。
7. ふたりの　したを　ちいさな　くもが　ながれます。
8. 「どっちに　いけば　もどれるの」　あたりは　まっしろ。
9. そらは　くもに　まるい　まどを　あけました。
10. まどから　みえたのは　あおい　うみ。　きらきら　なにかが　ひかります。
11. ひかりの　もとは　うみに　うつった　にじでした。
12. くまが　そらを　みあげると　にじの　かいだん。
13. 「これを　おりよう」　でも　とちゅうで　いろが　とぎれています。
14. なくなったのは　みどり。　あおと　きいろの　あいだです。
15. くまが　きいろを　はしっこまで　ぬりました。
16. そらは　むこうから　あおを　ぬって　きます。
17. まんなかで　ごっつん。　かさなった　ところが　みどりに　なりました。
18. 「できた」　にじの　むこうから　うれしい　こえ。
19. てを　つないだ　ふたりの　てのひらも　みどりです。

The same train and window lead to a different explanation of the
reflection. Now the pair need a way down. Their paint meets in the
middle, making the missing green. The gap in the rainbow closes, but
the brushes only suggest mixing colors and the final picture does
not show green palms. These two stories also share a substantial
opening stretch. The recent-title filter prevents drawing them back
to back in ordinary use.

## Diversity and continuity

The [comparison](../scripts/ai-picture-book/compare.mjs) exercises each
revision's JavaScript decoder and weights with independent Mulberry32
streams seeded 1–64, empty history and up to five attempts per draw.
The baseline is the merged read-aloud version at `bd6d5f8`.

| Across 64 draws | v2 | v3 |
| --- | ---: | ---: |
| Completed / attempts | 64 / 64 | 64 / 65 |
| Distinct texts | 62 | 63 |
| Opening titles | 29 | 26 |
| Most frequent title | 5 | 6 |
| Opening and early action combinations | 35 | 36 |
| Interior effect sequences | 31 | 51 |
| Settings / companion species | 13 / 6 | 13 / 6 |
| Final lines with companion masked | 29 | 21 |
| Final effects / locations | 9 / 13 | 10 / 13 |
| Characters per page with そら | 15–38 | 15–41 |

Seed 35 needed the retry. Page counts in v3 were 17 (6 books), 18 (3),
19 (20), 20 (13), 21 (18), 22 (1) and 23 (3). Separately, the first
endpoint examples found by continuing the seed sweep were 75 (16 pages)
and 105 (24), now covered by [tests](../tests/ai-picture-book.test.mjs).

The action proxy pairs the title with page three in v2 or pages five
through seven in v3, after masking the companion and removing two
optional exclamations. Investigation now occupies two or three pages.
The proxy can count wording differences as choices. Longer sequences
also have more ways for effects to differ. Fewer opening titles and
final lines appeared in this sample, despite retaining all 32 premises.
Seeds 32 and 59 repeated the entire cloud-moving story.

The model frequently reproduces the teacher. Of the 64 v3 books, **53**
matched a complete training text. I compared ordered page strings from
the sampler with all 25,600 training rows after stripping stage directions,
binding each row's animal, substituting そら and retaining punctuation and
spacing. The other eleven can still reuse entire passages. There is no
claim of original plots on every draw. The shared situations help causal
continuity but can pull the ending away from the initial theme.

Short clauses, spaced hiragana and sound words make most pages easy
to say aloud. Some terms like しおだまり may need explaining. The name
そら can be mistaken for the sky. Poses repeat and props can float
beside hands. The model can still splice text or lose context. This is a
technical review with synthetic input, without child testing or an
independent language assessment.

## Browser comparison

Apple M4 Max, macOS arm64, headless Chromium 153.0.8010.12, unthrottled
412 × 820 CSS pixel viewport on loopback HTTP. These are **desktop**
results with a narrow window. Physical Pixel 7a performance, network
transfer and battery use remain unknown. Each revision began in a fresh
browser. Three repeat draws retained title history. The harness fixes
the worker random stream to seeds 1–4 and saves each book explicitly
after measuring first read. All eight jobs succeeded on the first
proposal and all eight saves succeeded.

| Bytes | v2 | v3 |
| --- | ---: | ---: |
| Model | 418,453 | 492,112 |
| JS modules | 60,437 | 64,065 |
| Whole static project, uncompressed | 492,115 | 569,402 |
| Expanded worker arrays and scratch space | 1,525,008 | 1,653,376 |
| JPEG pages per book | 925,826–1,007,211 | 2,004,406–2,843,804 |
| Saved content including cover | 1,082,069–1,177,180 | 2,126,493–2,972,271 |

Saved bytes count the IndexedDB page blobs, another copy of the
first image for the cover and UTF-8 title, text and descriptions.
Physical storage may share blobs or add database overhead. The main
page's reported JS heap delta through the first book grew from 1.59
to 1.78 MiB. Repeat deltas were 0.10–0.42 and −2.86–0.52 MiB. These
snapshots include instrumentation and garbage collection. They exclude
the worker and native images. One 960 × 720 RGBA surface costs about
2.64 MiB. Peak process memory was not measured.

All times below are milliseconds. Init includes fetch, digest and
expansion. Inference includes parsing. Draw includes all time from
worker reply through the last JPEG, with the time inside asynchronous
encoding shown separately as a subset. Complete runs from the click
through that JPEG, including worker startup. Read includes decoding
the first image and two animation frames. Frames and gap count
animation callbacks and the longest interval while waiting.

| Run | Pages | Init | Inference | Draw | Encode | Complete | Read | Frames | Gap |
| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |
| v2 cold | 6 | 3.7 | 16.9 | 89.2 | 85.6 | 120.4 | 216.2 | 11 | 72.7 |
| v2 repeat | 6 | 3.0 | 15.1 | 93.6 | 88.7 | 152.2 | 198.6 | 12 | 18.2 |
| v2 repeat | 6 | 3.4 | 15.8 | 93.3 | 90.7 | 118.4 | 167.1 | 10 | 18.3 |
| v2 repeat | 6 | 3.5 | 15.6 | 95.8 | 92.9 | 120.2 | 167.7 | 10 | 18.5 |
| v3 cold | 17 | 3.8 | 15.0 | 275.0 | 267.6 | 303.5 | 399.7 | 22 | 68.3 |
| v3 repeat | 21 | 3.4 | 17.2 | 342.1 | 331.8 | 368.9 | 415.4 | 25 | 18.5 |
| v3 repeat | 23 | 3.4 | 18.8 | 373.5 | 362.1 | 402.0 | 449.2 | 27 | 18.1 |
| v3 repeat | 17 | 3.4 | 14.6 | 280.0 | 272.0 | 303.9 | 350.7 | 21 | 18.1 |

Encoding dominates elapsed time, including browser scheduling. Animation
frames continued throughout. Both cold runs had a longer gap. With
subsecond first reads here, the reader still waits for a complete book.
A slower phone may benefit from progressive display.

In separate seed 1 runs the local Japanese voice finished offline at
**6 / 6 in 29.5 seconds** and **17 / 17 in 75.7 seconds**. These are
wall times from pressing play to おしまい, including page gaps. Voice
availability and pacing vary across systems.

## Reproduction

Use the [Sandbox dependencies](../README.md#build-and-preview-locally)
and the shipped binary. See [training and export](ai-picture-book.md#training-and-export)
to regenerate it. Run from the repository root.

```sh
baseline=$(mktemp -d)
git archive bd6d5f8345adf4d2fe8a4c9fe9df4450739d48ce projects/ai-picture-book | tar -x -C "$baseline"
node scripts/ai-picture-book/compare.mjs "$baseline" .
node scripts/ai-picture-book/evaluate.mjs "$baseline"
node scripts/ai-picture-book/evaluate.mjs
# Optional, plays the first book if a local Japanese voice is installed.
node scripts/ai-picture-book/evaluate.mjs "$baseline" --narrate
node scripts/ai-picture-book/evaluate.mjs --narrate
# Rewrites the three contact sheets above.
node scripts/ai-picture-book/evaluate.mjs --samples
```
