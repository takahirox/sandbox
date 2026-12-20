# AR Hide and Seek

[Open Treasure Hunt](../projects/ar-hide-and-seek/index.html) on a secure origin
in Android Chrome with ARCore. Start AR in a well-lit room, scan some textured
surfaces and use the ring to put three chests down. Undo removes the last one.
Turn away, tap **Pass phone** and keep the phone in the same room. The seeker
taps **Start seeking**, walks carefully and taps visible chests within 1.5 m.
After the last chest opens, **New round** starts over in the same session.

## Compatibility and privacy

The entry screen is a labeled still. A capability check can rule out immersive
AR before play. Only **Start AR** requests a session. The browser must grant
hit testing, anchors, a DOM overlay and CPU depth sensing. The renderer needs
WebGL 2, a single handheld view and 16-bit depth (requested as luminance-alpha).
ARCore support alone does not guarantee that combination. Missing features
prevent play. The gallery skips the capability check and disables session entry.

The browser composites the camera behind the transparent XR layer. The app
never obtains camera images. Depth, poses, light estimates and round state are
ephemeral. There is no account, network service, browser storage or persistent
anchor. Exit, page exit and native session end release anchors, the hit-test
source, event listeners and GL resources. Late anchor results are deleted.

## How it works

- [app.mjs](../projects/ar-hide-and-seek/app.mjs) owns one session across Hide,
  the opaque handoff, Seek and replay. A placement creates a hit-test anchor
  and remembers a facing angle relative to it. The chest opens about a back
  hinge and reveals coins before retiring its anchor.
- [tracking.mjs](../projects/ar-hide-and-seek/tracking.mjs) accepts near-level
  surfaces 0.35–2 m away with 21 cm clearance between centers. It projects the
  hit into the view and checks real depth there. Every frame resolves the
  viewer and each original anchor in local space, including during handoff.
  Missing, emulated or invalid poses, large jumps, fast motion, visibility
  changes and reference-space resets pause interactions. The next five stable
  poses reestablish tracking. A reset discards the previous coordinates and
  queued input. The app never builds replacement anchors from old coordinates.
  After 20 seconds of continuously missing poses with placed items, or if the
  session ends, it explains why the hiding spots are lost and offers restart.
- [renderer.mjs](../projects/ar-hide-and-seek/renderer.mjs) uploads the current
  depth buffer as an integer texture. Each fragment maps its viewport position
  to top-left normalized view coordinates, applies the XR depth transform and
  compares the scaled sample to axial camera depth, following the
  [WebXR depth interpretation](https://immersive-web.github.io/depth-sensing/#interpreting-the-results).
  Rendering allows 8 mm of surface noise. Zero or out-of-view samples are
  discarded. A missing or largely blank depth frame clears the layer and
  blocks play until fresh data arrives.
- A tap requests a one-pixel ID pass in the next valid frame. It draws the same
  geometry with the same projection and depth test. The nearest fragment must
  be in reach and pass a stricter 3×3 neighborhood test with no depth allowance.
  This reduces false collections along furniture edges. Only this pass reads
  a pixel back. A contact shadow or reticle is never a target.

## Art and limitations

[model.mjs](../projects/ar-hide-and-seek/model.mjs) and the shaders are original
work for this project. The 16 cm chest uses batched geometry for beveled slats,
arched lid, brass bands, studs, handles, keyhole and coins. A seeded noise
texture supplies wood grain and metal wear. Lighting combines diffuse and
specular shading, approximate room reflections and a soft contact shadow.
An optional XR light probe supplies direction and color. Otherwise the key
light is fixed. [preview.jpg](../projects/ar-hide-and-seek/preview.jpg) is a
local browser render of the same model over a shelf background generated for
this project with OpenAI image generation. It contains no real camera data.
There are no downloaded models, texture packs or runtime dependencies.

Choose broad, safe surfaces. A center hit cannot establish support under every
corner. Low-resolution or noisy depth can clip objects or miss thin obstacles.
WebXR exposes limited tracking diagnostics. Poor light and camera obstruction
are detectable only through their effect on the reported poses and depth.
Consistent drift or inaccurate depth can fool these checks. This is a one-room
game on one phone. Leaving the session loses all positions.

## Validation for issue #98

Use the [repository setup](../README.md#build-and-preview-locally), then run
`node --test tests/ar-hide-and-seek.test.mjs tests/gallery.test.mjs` and
`python3 scripts/build_site.py`.

Local Chromium tests used synthetic XR interfaces with actual WebGL 2 shaders,
touch input and pixel readback. They covered placement, undo, same-session
handoff and replay, interrupted tracking, loss and cleanup, reach, rotated
depth, partial and full obstruction, invalid samples, denial and unsupported
capabilities. The gallery produced identical covers in two builds without
blocked network traffic. Visual checks covered the shelf still, phone and
desktop layouts, an obstacle across the chest and the open lid and coins on
a floor fixture. A local SwiftShader check averaged about 20 ms per frame for
40 warmed-up 720×1280 draws of three closed chests with synthetic depth.
This excludes camera and tracking work.

Live phone AR, real lighting, tracking drift, depth registration and on-device
performance remain unverified. After merge, Pages deployment, public loading
and capability UI checks are pending. Record those results and any available
live AR observations separately.
