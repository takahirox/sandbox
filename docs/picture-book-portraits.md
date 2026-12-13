# Drawing the protagonist of わたしのえほん

[Issue #80](https://github.com/takahirox/sandbox/issues/80) updates the
[picture book](ai-picture-book.md). A photo supplies colors and proportions
once, when the reader confirms the crop. The book draws the character from
shapes on every page.

## Choosing a local approach

- Posterizing a crop would be cheap, but would preserve the original pose,
  expression and background. Redrawing eyes and mouths over it would still
  require alignment and removing the features underneath.
- [MediaPipe Face Landmarker](https://developers.google.com/edge/mediapipe/solutions/vision/face_landmarker?tab=Web)
  could handle more head angles. The Web version uses a model, a WebAssembly
  runtime and a synchronous detection call. Its mesh would still need a hair
  drawing strategy. The [repository](https://github.com/google-ai-edge/mediapipe)
  lists Apache 2.0. Redistributing a model would require checking its terms
  separately. We did not adopt or benchmark this dependency.
- The existing manual framing step makes a smaller approach practical for
  phone browsers. The [extractor](../projects/ai-picture-book/character.mjs)
  uses [Canvas pixel access](https://developer.mozilla.org/en-US/docs/Web/API/CanvasRenderingContext2D/getImageData)
  on one 100 × 100 thumbnail. Work after decoding is bounded independently
  of camera resolution. It adds no model, training set or external runtime.
  The drawing code and shapes use the project's [MIT license](../projects/ai-picture-book/LICENSE.txt).

The extractor searches near the guide for two level dark patches with
lighter surroundings. Their separation sets the scale. It samples the cheeks
and crown, traces changes in color across the cheeks and jaw, and checks how
far hair extends over the forehead and down the sides. Contrast below the
eyes helps locate the mouth. The output is a frozen set of rounded drawing
dimensions, colors and hairstyle choices. It does no matching, identity
lookup or demographic classification. The app drops the thumbnail and
clears the source on acceptance or dismissal.

The [renderer](../projects/ai-picture-book/art.mjs) draws hair, ears, cheeks,
eyes, brows and mouth using the same paper grain as the coat and scenery.
The part stays on the same side when the companion moves. A look in the
rain raises the inner brows, finding an item opens the eyes, singing opens
the mouth, and jumping closes the eyes in a grin. Sleep uses relaxed lids.
The tilt, gaze and arms follow the scene. No photo enters the page renderer,
story worker or shelf. The shelf still saves only finished pages and text
on explicit request, with the existing cover and limits.

**Limits.** Use one well-lit, upright face with both eyes open. Low contrast
or poor alignment can prompt another try. The checks are heuristics and can
also accept non-faces. Shadows, glasses, headwear, similar hair and background
colors, a tilted head or a different crop can change the result. Hair has
four front shapes and three lengths. Fine details such as freckles, eye
color and accessories are lost. The preview lets the reader try another
photo. These examples show stylized resemblance, with no guarantee of
likeness or evaluation on real children.

## Generated pages

These images and timings document the portrait change at `e62c1f8` with
the original v1 story model. See the [v2 examples](ai-picture-book.md#complete-examples)
and [browser measurements](ai-picture-book.md#browser-cost) for the new
generator with the same illustrated portraits.

The [four fictional inputs](../scripts/ai-picture-book/portraits.jpg) are a
single synthetic sheet in reading order. Each pair below uses the same
name, trained story model and seeded random stream. The left image is page
one at `2fc6b43`. The right sheet shows all six new page illustrations in
reading order, taken from the reader's JPEGs. Open a sheet for a larger view.

| Original page one | Illustrated book |
| --- | --- |
| ![Dark bob and bangs in the original fox scene](portrait-before1.jpg) | ![Same bob in rain, jumping through bubbles and running under a rainbow](portrait-after1.jpg) |
| ![Short light hair in the original panda scene](portrait-before2.jpg) | ![Short tuft and narrower jaw, worried search and surprise at the star](portrait-after2.jpg) |
| ![Dark curls in the original bear scene](portrait-before3.jpg) | ![Round cheeks and curls across sleep, surprise and a joyful flight](portrait-after3.jpg) |
| ![Long side part in the original cat scene](portrait-before4.jpg) | ![Side-swept hair when facing either way, singing and flying](portrait-after4.jpg) |

## Desktop measurements

Apple M4 Max, 64 GiB, macOS arm64, headless Chromium 153.0.8010.12,
412 × 820 CSS pixels, loopback HTTP, no throttling. Each pair of rows compares one
original run with its illustrated counterpart. Times are in milliseconds.
Each run starts in a fresh context. These are desktop observations.
Physical Pixel 7a timing, memory and responsiveness are unknown.

| Fixture / seed | Version | Portrait | JPEG 1 | JPEG 6 | Reader | Frames | Longest gap |
| --- | --- | ---: | ---: | ---: | ---: | ---: | ---: |
| Bob / 78 | Original | 0.9 | 36.8 | 119.5 | 166.0 | 10 | 17.7 |
| | Illustrated | 2.3 | 35.6 | 118.2 | 165.8 | 10 | 17.9 |
| Tuft / 79 | Original | 1.0 | 38.8 | 121.9 | 168.4 | 10 | 17.7 |
| | Illustrated | 2.5 | 35.2 | 118.5 | 164.9 | 10 | 17.5 |
| Curls / 87 | Original | 1.1 | 38.3 | 121.9 | 168.1 | 10 | 18.3 |
| | Illustrated | 2.4 | 36.7 | 120.4 | 165.2 | 10 | 17.2 |
| Side part / 80 | Original | 1.0 | 25.7 | 104.8 | 150.8 | 9 | 22.0 |
| | Illustrated | 2.5 | 35.8 | 119.0 | 165.0 | 10 | 18.1 |

Portrait measures confirmation through synchronous preview drawing, after
file decode and framing. Time to the next animation frame was 7.9–16.4 ms
originally and 8.6–16.8 ms with illustration. JPEG times start separately
at book creation and include worker startup, inference and serial encoding.
JPEG 6 completes the book. Reader includes first image decode and two
animation frames. Frames and gaps cover creation through reader display.
Confirmation added about 1.4 ms. Frames continued during generation.
Four runs cannot resolve small differences in generation speed.

- **Transfer.** JavaScript grew from 34,343 to 44,925 bytes. HTML and CSS
  grew from 11,019 to 11,336 bytes. Total increase is 10,899 bytes raw or
  4,313 bytes with Node's default gzip per file, excluding headers. Added
  model, third-party runtime and art asset transfer is zero. The 84,349-byte
  story model is unchanged. Fixtures and evaluation images live outside the
  deployed project.
- **Memory.** With Chromium's `--enable-precise-memory-info`, the increase
  in `performance.memory.usedJSHeapSize` from just before confirmation to
  reader display ranged from 0.48–0.62 MiB originally and 1.65–1.72 MiB
  with illustration. These snapshots include test instrumentation and
  temporary allocations subject to garbage collection. They do not measure
  peak process memory, native image surfaces or the worker. A 100 × 100
  RGBA readback is 40,000 bytes plus its temporary canvas. The former
  256 × 256 portrait canvas held about 256 KiB of RGBA for reuse. The
  page surface remains about 2.64 MiB. Encoded books totaled 984,132–997,844
  bytes originally and 965,532–982,317 bytes with illustration.

## Reproduce

Use a checkout of `e62c1f8` for the v1 app and its evaluation script.
Follow the [repository Playwright setup](../README.md#build-and-preview-locally)
in that checkout and run from its root. The site build recreates `_site`, so extract
the baseline after any build. Omit `--samples` to log measurements without
rewriting the images. Only the test harness fixes the worker random stream.

```sh
mkdir -p _site/baseline
git archive 2fc6b43 projects/ai-picture-book | tar -x -C _site/baseline
node scripts/ai-picture-book/evaluate.mjs --baseline --samples
node scripts/ai-picture-book/evaluate.mjs --samples
node --test tests/ai-picture-book.test.mjs
```

The [fixture loader](../scripts/ai-picture-book/sample.mjs) splits the
768 × 768 JPEG into four 384 × 384 files in memory. The fixture was made
once with the built-in image generation tool and resized for tests. The
app never calls an image service.

<details>
<summary>Synthetic fixture prompt</summary>

A square 2 by 2 contact sheet of four entirely fictional, computer-generated photographic school portraits for software testing. Four equal square tiles touching edge to edge, no borders or text. Each shows a different fully clothed smiling child facing straight forward, both eyes open, level, no glasses. Close framing in each tile, entire hair visible with small margin above, chin near bottom, eyes halfway down. Top left straight black bob and blunt bangs, round face. Top right short tousled golden blond hair brushed up off forehead, freckled narrow face. Bottom left fluffy tight dark curls, deep brown complexion, full cheeks. Bottom right long auburn hair parted on the side and swept to the right. Natural soft daylight, realistic skin texture, different soft out-of-focus backgrounds, casual colorful crew neck shirts.

</details>
