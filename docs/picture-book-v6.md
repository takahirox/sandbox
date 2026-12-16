# Whole-story Japanese picture books

For [#92](https://github.com/takahirox/sandbox/issues/92), the
[reader](ai-picture-book.md) now samples one continuous story with a
four-layer Transformer. The biggest improvement is follow-through. The
model often brings back an early detail to resolve the story. Its main
limitation is how closely it follows its teacher examples.

## Training data

- **Literature** — 197 Japanese public-domain works, 482,131 cleaned
  characters. The [original manifest](../scripts/ai-picture-book/works.jsonl)
  contributes 184 training works. Its 29 test works remain excluded from
  vocabulary and training. I added [13 editions](../scripts/ai-picture-book/additional-works.jsonl)
  by 新美南吉, 竹久夢二, 豊島与志雄 and 宮沢賢治, including たけのこ,
  玩具の汽缶車, 夢の卵 and 虹の絵の具皿. From the extended catalog I
  considered additional modern-spelling K913 titles outside the original
  title families and screened the bodies for disturbing material. Both
  manifests use the same single-author, rights-flag, catalog, hash and
  near-duplicate checks. See [edition criteria](picture-book-v4.md#provenance-and-rights)
  and [Aozora Bunko's terms](https://www.aozora.gr.jp/guide/kijyunn.html).
  The PD-JP assessment is specific to those editions. The modified catalog
  data carry CC BY 4.0 attribution in the [notice](../projects/ai-picture-book/LICENSE.txt).
  I also checked the [NDL API](https://lab.ndl.go.jp/service/tsugidigi/apiinfo/)
  and [童話 results](https://lab.ndl.go.jp/dl/api/book/search?keyword=%E7%AB%A5%E8%A9%B1&searchfield=metaonly&size=5&withouthighlight=true).
  These included studies and edited collections. I left those out because
  OCR cleanup, separating stories and checking individual contributors
  would need a separate preparation pass.
- **Synthetic language training** — 36,000 distinct stories, 7,016,325
  characters, from the first training shard of
  [SimpleStories-JA](https://huggingface.co/datasets/SimpleStories/SimpleStories-JA/blob/d25370316dd77ec0ee4fd9db57bfe57075cf4b90/README.md).
  The publisher identifies GPT-4o-mini as generator and lists MIT terms.
  [Preparation](../scripts/ai-picture-book/stories.py) pins the revision
  and SHA-256 and selects in file order by length, sentence count, quotation
  balance, early protagonist and vocabulary exclusions. This gave Stage 1
  many complete short narratives in contemporary Japanese. Some are
  repetitive or have odd morals.
- **Dedicated distillation** — I generated [80 original Japanese teacher
  sequences](../scripts/ai-picture-book/teacher-stories.tsv) for this
  change, two different tellings of each of 40 plots, and reviewed the
  stories and kana. These synthetic training examples are under the project
  MIT license. The first column is a topic noun. The second column counts
  full stops at corresponding points in the two tellings. The third is a
  complete story with the child and companion replaced by role markers.
  No source texts or teacher files are copied to the site.

## Model and decision to distill

I chose a compact decoder trained from scratch to fit the whole context,
vocabulary and CPU inference code into the existing static worker. For
comparison, even one byte per parameter for [LLM-jp-3-150M](https://huggingface.co/llm-jp/llm-jp-3-150m)
would take roughly 150 MB. I did not benchmark a pretrained model.

[Training](../scripts/ai-picture-book/train_transformer.py) uses MeCab and
IPADIC surface forms, readings and spacing flags with individual kana for
rare words. All 4,096 IDs survive export. Each sequence starts with a book
marker and a repeated topic noun or untitled marker, then the prose and
a learned end token. A long literary work can span multiple windows.
Each selected synthetic story fits in one 256-step window. The 37,545 training
rows contain 5,227,146 non-padding tokens including controls and window
overlap. The model has width 192, six attention heads per layer, rotary
positions, RMSNorm, SiLU and 10% embedding dropout. Stage 1 used 4,000
AdamW steps of 24 windows each.

I sampled eight Stage 1 stories with a topic and child marker. Even
though they stayed on topic longer than [v5](picture-book-v5.md), the
flower book had water sprout and the snow book finished building a snowman
after it had already come to life. A clean retrain also lost the plot.
The star story left a quotation hanging at 「星に願いをかけるのは」 and
the snow story repeated 力を合わせて. I proceeded to Stage 2.

For 950 steps of sequence-level distillation, half of each batch is
still sampled from Stage 1. The rest comes from the teacher stories.
The trainer masks some prefix tokens and varies tense, optional modifiers, synonyms and role
references during training. This is augmentation of 80 examples. It
doesn't add more independent works. To reduce verbatim recall, 65% of
teacher draws start with the other telling up to a corresponding point.
Loss for those draws covers only the continuation. The browser receives
neither these alignments nor any passages. I tried a broader teacher mix with
78 additional filtered SimpleStories examples. The resulting books included
an unexplained さとし on a balloon ride and a flower story that ended
with a generic lesson about social bonds. I preferred the smaller
distillation set for consistency and endings.

## Browser inference

The [3,253,013-byte model](../projects/ai-picture-book/story-v6.bin)
has 3,053,248 trainable parameters.
The [worker](../projects/ai-picture-book/worker.mjs) checks SHA-256 before
expanding row-scaled int8 matrices. The [decoder](../projects/ai-picture-book/model.mjs)
uses ordinary JavaScript typed arrays and caches attention keys and
values. Each token sees the entire book so far. The model samples a
drawable title excluding recent titles, then continues from the child
marker. The completion must contain the title, balanced quotes, a final
full stop and the end token. An exact match to a teacher reading after
role normalization and removal of spaces and punctuation triggers a
retry. The model stores 80 FNV-1a fingerprints for this check. A hash
collision can only reject a candidate. A run of low-probability tokens, a duplicated
sentence or an unusable layout can trigger a fresh attempt. There are
at most five attempts. Dynamic programming lays out 16–24 pages,
preferring punctuation and keeping inflections attached. Illustration
cues only affect the drawings. The worker receives recent title IDs.
The name and portrait stay on the main thread.

## Books from the shipped model

I read these three complete books in generation order. Links show every page.
The [browser check](../scripts/ai-picture-book/evaluate.mjs) ran against
the local site build on an M4 Max in Chromium 153.0.8010.12 at a 412 × 820
viewport. It used the fictional portrait, そら and worker seeds 1, 2, 3.
It used the repeat button twice, saved all three to IndexedDB, decoded
each JPEG and compared every displayed page with the personalized output.
Each book took one attempt. Times are milliseconds from the actual worker
and UI. Click to paint includes rendering and encoding the full book.
A cold Pages download and a slower device can take longer.

| Complete book | Pages | Load and initialize | Inference | Click to paint |
| --- | ---: | ---: | ---: | ---: |
| [そらと うた](picture-book-v6-1.jpg) | 16 | 14.0 | 218.9 | 599.9 |
| [そらと とけい](picture-book-v6-2.jpg) | 16 | 13.6 | 230.5 | 566.5 |
| [そらと つき](picture-book-v6-3.jpg) | 16 | 13.3 | 230.8 | 566.6 |

In v5's song book the bear appears twice and the phrase うたに ひかっていました
is hard to parse. Here the child wants to sing with an echo. The bear
works out when to join in and even the goodbye comes back in harmony.
The three voices on the last page require counting the mountain.
The clock book turns a stopped clock and a wait for a snack into a joke
about a rumbling stomach. The rabbit's いつでも would sound better as
いつまでも. The moon story gives the child and panda a question they can
test by taking separate paths. They meet again, each sure that the moon
followed them, then walk home together.

These are more satisfying read-aloud stories than v5. Repeated subjects
and questions usually serve the story. There are still tense shifts,
awkward page turns, repeated drawings and mismatches such as a clock
tower for a clock at snack time. Some less successful runs repeat an
action or invent a word. For example, independent seed 63 produced
もんを さわしてしまいます about a wave reaching a sandcastle gate.

In the [64 independent draws](../scripts/ai-picture-book/compare.mjs)
without title history, 52 finished on the first attempt and 12 on the
second. They covered 19 titles, 62 books of 16 pages and two of 17 pages.
[Checking reuse](../scripts/ai-picture-book/overlap.py) found no exact
normalized matches to the 80 original teacher sequences. The median
closest character similarity was **0.862** using Python SequenceMatcher
on kana with punctuation and spaces removed and roles restored. This
includes common inflections and can mistake a literal animal for the
companion. The result also reflects genuine heavy reuse. Expect familiar
plots and long shared passages, sometimes nearly a whole teacher story.
I chose to keep this tradeoff for clearer language and stronger endings.
This small model cannot reliably invent new plots or guarantee
child-appropriate output. Preview before reading aloud.

## Reproduction

Run from the repository root with Python 3.13, Apple silicon and the
[Playwright setup](../README.md#build-and-preview-locally). Only the
fetch step downloads corpora. Keep the cache outside the worktree.
The seed is 92. GPU training can vary between runs. Update the worker
digest when replacing the model and regenerate the examples.

```sh
cache=$(mktemp -d)
uv venv --python 3.13 "$cache/env"
py="$cache/env/bin/python"
uv pip install --python "$py" mlx==0.32.5 numpy==2.5.5 pyarrow==26.0.1 \
  mecab-python3==1.0.12 ipadic==1.0.0
"$py" scripts/ai-picture-book/stories.py fetch "$cache"
"$py" scripts/ai-picture-book/stories.py build "$cache"
"$py" scripts/ai-picture-book/train_transformer.py "$cache"
"$py" scripts/ai-picture-book/train_transformer.py "$cache" --distill
cp "$cache/student.bin" projects/ai-picture-book/story-v6.bin
shasum -a 256 projects/ai-picture-book/story-v6.bin
# 210c08e9643e972bd1a127ec65686f000defc874ed3371cdccf95a4950f382d5
python3 -m unittest discover -s tests -v
node --test tests/ai-picture-book.test.mjs
python3 scripts/build_site.py
node scripts/ai-picture-book/evaluate.mjs _site --samples
node scripts/ai-picture-book/compare.mjs --json | "$py" scripts/ai-picture-book/overlap.py
```

## After merge

On 2026-12-16 the [Pages build and deployment](https://github.com/takahirox/sandbox/actions/runs/49758538968)
succeeded for [merge commit b3472df](https://github.com/takahirox/sandbox/commit/b3472df17bd3e01bb93978b0e567f79c7143c472).
In a fresh Chromium 153 session at 412 × 820, the
[published reader](https://takahirox.github.io/sandbox/projects/ai-picture-book/)
fetched `story-v6.bin` (HTTP 200, 3,253,013 bytes). Its SHA-256 matched
the merged worker’s expected digest,
`210c08e9643e972bd1a127ec65686f000defc874ed3371cdccf95a4950f382d5`.

With the first fictional test portrait and the name そら, the reader
opened 「そらと すず」 1.87 seconds after clicking Create, including the
model download. The [live check](https://github.com/takahirox/sandbox/issues/92#issuecomment-7764961111)
advanced from page 1 through page 16 and confirmed nonempty text and a
successfully decoded illustration on every page.
