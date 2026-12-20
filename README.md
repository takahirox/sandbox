# sandbox

A lightweight playground for independent web experiments, published at
<https://takahirox.github.io/sandbox/>. The home page discovers projects
automatically; there is no project registry to maintain.

## UI/UX

Apply these principles to the home page and each project's user-facing interface:

1. **Keep it simple.** Show only necessary information and actions; avoid
   unnecessary UI elements.
2. **Show, don't tell.** Prefer layout, spacing and visual hierarchy over
   explanatory labels or prose to communicate structure.
3. **Intuitive and predictable.** Keep appearance and behavior consistent with
   user expectations; don't interrupt the user's work.

Preserve necessary control labels, accessible names, error messages, and
information needed to use the interface. Simplification must preserve meaningful
consent, destructive-action safeguards, and necessary warnings.

## Add a project

1. Create `projects/<project-name>/index.html`. Prefer a lowercase name with
   hyphens, such as `happy-cat`, for a readable, stable URL.
2. Put any CSS, JavaScript, images, and other static assets in that directory.
   Use relative asset links (for example, `./style.css`), since the site lives
   under `/sandbox/` rather than the domain root.
3. Commit the files and merge them to `main` through the development flow below.

Every immediate directory under `projects/` with an `index.html` file is listed
on the home page and published at
`https://takahirox.github.io/sandbox/projects/<project-name>/`. The directory
name supplies a readable card title; no metadata, framework, package manifest, or
per-project deployment configuration is required. Renaming the directory changes
the URL. Directories without an entry point are not published.

See [Happy cat](projects/happy-cat/index.html) for a standalone static example.
The [walk to hospital](projects/walk-to-hospital/index.html) toy uses large arrow
buttons (tap or hold) and keyboard arrows to walk, arrive, and play again.
[AR Hide and Seek](docs/ar-hide-and-seek.md) lets two players take turns
hiding and finding treasure chests in one room on a depth-capable Android phone.
The [Japanese three-choice quiz](docs/kids-ai-quiz.md) uses a small trained
language model to generate and check rounds in the browser.
The [Japanese picture book](docs/ai-picture-book.md) draws a character from a
photo, generates a story locally and saves favorite books on this device.
The [Persistent Counter](docs/persistent-counter.md) adds a small Cloudflare
Worker, Durable Object, WebSocket, and D1 backend while keeping its frontend in
this static project layout.
The [online rock-paper-scissors game](docs/rock-paper-scissors.md) uses the same
Worker deployment with a separate Durable Object for five public rooms,
anonymous players, and live spectators.
[Shared Bingo](docs/bingo.md) adds one account-free global session with private
cards, a caller role, and synchronized calls in the same Worker.
[P2P Pong](docs/p2p-pong.md) uses that Worker only for private signaling, then
plays a two-player Pong match over direct STUN-only WebRTC DataChannels.
All files within a discovered project are public, so keep source-only or private
files outside it. Use ordinary files and directories; symbolic links are rejected
by the build. Projects that need build tools can generate static files into this
same layout before the site build; automatic per-project builds are not included.

## Photo Puzzle progress

[Photo Puzzle](projects/photo-puzzle/index.html) saves the current round on the
device after a photo change, shuffle, or tile swap. The project keeps one active
IndexedDB record per browser origin. A tab marker in `sessionStorage` lets the
same tab restore that record after a reload. Opening a separate tab shows the
sample and leaves the existing save in place until someone plays in that tab.
A browser that duplicates a tab's session may also copy its marker. A single
IndexedDB marker orders pending saves across tabs so a slower photo encode
cannot overwrite a newer round.

The record contains a version, a tab marker, nine tile positions, and a save ID
for rounds updated by the player. For a custom photo, it also contains the aspect
ratio and a lossless PNG made from the oriented board image. The PNG is limited
to a 1536 px edge and 10 MiB. Solved state comes from the tile order. The original
file, its name and EXIF, drag state, and camera stream stay out of storage.
Choosing or taking another photo overwrites the saved round. **Use sample**
replaces it with sample progress and removes the custom PNG. The gallery always
uses its own fixed sample round.

Progress stays local to the browser. Closing a tab may leave its record on disk
until the next saved round or until site data is cleared. If the browser blocks
or evicts storage, loses the tab marker, or interrupts a save, the puzzle may
resume at the last successful checkpoint or open a fresh sample. Leaving and
returning to a live tab keeps its in-memory round. The webcam closes on page
exit and stays off on restore.

## Build and preview locally

Use Python 3.9 or newer and Node.js 22 or newer. Screenshot capture reuses the
existing pinned Playwright dependency. From the repository root:

```sh
npm ci --prefix workers/persistent-counter
# On Linux/CI, add --with-deps to install Chromium's system dependencies too.
npm exec --prefix workers/persistent-counter -- playwright install chromium
python3 -m unittest discover -s tests -v
node --test tests/pokemon-coin-flip.test.cjs tests/gallery.test.mjs tests/walk-to-hospital.test.mjs tests/learn-the-clock.test.mjs \
  tests/kids-ai-quiz.test.mjs tests/kids-ai-quiz-browser.test.mjs \
  tests/ai-picture-book.test.mjs tests/ar-hide-and-seek.test.mjs tests/photo-puzzle.test.mjs tests/photo-puzzle-browser.test.mjs
python3 scripts/build_site.py
python3 -m http.server 8000 --directory _site
```

Open <http://localhost:8000/> and follow the project links. The build recreates
`_site/` from all current projects, preserving their assets and generating the
home page and real 1280×720 JPEG covers under `_site/covers/`. Every discovered
project is captured automatically, including newly added directories. Covers
use a fixed viewport, locale, timezone, date, random seed, reduced motion, and a
short settling period; animations are disabled for capture. No project registry
or uploaded images are needed. Generated output is ignored by Git and never
written into project source folders. Stop the server with Ctrl-C.

Capture runs in fresh browser contexts against a temporary, read-only loopback
server at `/sandbox/`. Only GETs within the current local project are allowed;
external traffic, other methods, WebSockets, and service workers are blocked.
`api-config.json` is replaced **in the capture browser only** with an empty API
URL. Persistent Counter, rock-paper-scissors, Bingo, and P2P Pong show their
actual unavailable/offline UI, with no simulated live counts or players. No
production credentials or backend runtime are needed, and deployed project
files retain their original API configuration. Remote fonts, images, scripts,
and other required external assets cause a visible unavailable cover rather
than a misleading partial screenshot; keep preview assets local.

Each project has a 12-second capture limit. Failed captures leave a clickable
card labeled “Screenshot unavailable,” log a bounded reason, and record the
project's status in `_site/capture-report.json`. The build continues for other
projects; missing Playwright/Chromium or broken tooling fails the build with
setup guidance. Missing covers in an already published gallery also get a
visible fallback. The homepage loads only covers and a small image-error
handler, never the project apps. Use
`python3 scripts/build_site.py --skip-screenshots` for a Python-only preview
with explicit cover placeholders.

## GitHub Pages deployment

The [Pages workflow](.github/workflows/pages.yml) tests and builds on pull
requests, and automatically publishes `_site/` on every push to `main` (including
merges). It can also be run manually from the Actions tab on `main`. Each build
includes all discovered projects, so adding one preserves the existing projects.
Pull requests only validate the build; deployment runs on `main`.
The workflow also tests the Persistent Counter, rock-paper-scissors, Bingo, and
Pong backends, browser integrations, screenshot safety, and responsive gallery behavior.
On `main`, it provisions D1, applies migrations, and deploys the Worker and
Durable Object configuration before building the Pages artifact with its public
API URL. The final build captures local screenshots on both pull requests and
deployments, after any production API configuration has been generated, without
contacting that API. See the
[counter deployment and local checks](docs/persistent-counter.md) for Node.js
prerequisites, token permissions, and required post-merge verification.

One-time repository setup: in **Settings → Pages → Build and deployment**, select
**GitHub Actions** as the source. Ensure GitHub Actions is enabled and any
`github-pages` environment protection rules allow deployment from `main`.
See [GitHub's Pages workflow documentation](https://docs.github.com/en/pages/getting-started-with-github-pages/using-custom-workflows-with-github-pages).
For changes requiring publication verification, after merging check the **Deploy
playground to Pages** workflow in the Actions tab and visit the site and follow
its project links. Follow the [merge and closure lifecycle](docs/development-flow.md#5-merge):
close the fully implemented Issue at merge, then record required post-merge evidence.
No repository setting or workflow edit is needed when adding subsequent projects.

## Development

For AI-assisted development and review, see the [development flow](docs/development-flow.md) and [review guidelines](docs/review-guidelines.md).
Choose validation using the [test and CI performance principles](docs/development-flow.md#test-and-ci-performance-principles).
