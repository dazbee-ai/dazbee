# Stateless layer animations, stackable motion clips, and video/audio timelines

Dazbee animates multi-size ad creatives directly on its CanvasKit renderer without embedding an external animation runtime, while keeping static editing effortless and video/audio timelines unified from the start.

## Decisions

1. **Zero-dependency pure stateless evaluator (`Pose = f(Design, t)`)**: `@dazbee/renderer` evaluates a frame at any timestamp `t` deterministically with no mutable tween engine and no external runtime dependency (avoiding GSAP's visual-builder license restrictions and DOM-coupled plugins). Easing covers power1–4, expo, circ, sine, back, elastic, bounce, steps, slow, deterministic seeded rough, cubic Bézier, and closed-form analytical damped harmonic springs (underdamped, critically damped, and overdamped) evaluated in O(1) for instant scrubbing.
2. **Stackable motion clips and curved motion paths (no raw keyframes in v1)**: Each layer holds an optional `motion` object with an active visibility span (`trimStart` / `trimEnd`), an ordered stack of composable `MotionClip`s (`enter`, `loop`, `exit`, and `transform`), and an optional cubic Bézier `MotionPath`. Overlapping clips compose deterministically: translations, rotations, skews, and blurs add; scales and opacities multiply; clip reveals intersect; stroke trim narrows. `TransformClip` supports `holdAfter` (default true) so sequential beats accumulate cleanly. Raw per-property keyframe tracks remain cleanly additive for a future version.
3. **Active-span editing, settled presets, and live playback**:
   - In **`edit`** mode (stopped on canvas), layers outside their active span `[trimStart, trimEnd]` are hidden and skipped by hit tests, preventing multi-scene clutter. All clips and `MotionPath` settle at their resting identity so layers remain aligned with selection bounds and hit testing while editing, while `transform` destination ghosts and `MotionPath` Bézier waypoints are rendered on the overlay and directly editable on canvas. Selecting an off-time layer jumps the playhead into its active span.
   - In **`live`** mode (playing, scrubbing, paused-live inspection, animated export, or live static snapshot), every clip evaluates at `t` for exact frame parity with CPU export (ADR-0005).
4. **Multi-frame ads and sequential Play All**: Directional slide distances are stored as a percentage of the frame's matching dimension (`distancePct`), adapting automatically across ad sizes (`1080×1080`, `1080×1920`, `300×250`). `TransformClip` `(dx, dy)` and `MotionPath` waypoints scale proportionally when copied across linked frames or when adding sizes. Play All steps through animated frames sequentially in page order, following each frame in the timeline.
5. **Video as fill (ADR-0006) and frame-level audio clips**: `VideoPaint` joins `Paint` alongside `ImagePaint` so videos inherit shapes, masks, crops, fit modes, adjustments, and filters. Audio lives as `AudioClip[]` on `Frame.timeline.audio` so frames own audio lanes cleanly without polluting the visual layer tree. Both ship in one schema bump (`SCHEMA_VERSION: 23 → 24`).
6. **CPU exports only (ADR-0005)**: Animated MP4 (H.264), WebM (VP9/VP8 with alpha), GIF (with alpha), and timestamped static snapshots render on a single reused CPU CanvasKit surface inside the export worker — never reading pixels from WebGL.

## Considered options

- **Embedding GSAP**: Rejected. GSAP's Webflow license restricts visual no-code animation builders, and its DOM-oriented plugins (SplitText, MorphSVG, DrawSVG) cannot draw on CanvasKit or run deterministically in Node CPU exports.
- **Raw per-property keyframe tracks in v1**: Rejected for v1. Keyframes create auto-key confusion for marketers making multi-size ads and require complex cross-size retargeting; stackable clips cover 95% of motion design while staying simple to copy across ad sizes.
- **Separate video layer type**: Rejected; contradicts ADR-0006. Keeping video as a `Paint` lets any graphic or masked shape hold video with existing crop, fit, filter, and corner radius machinery.

## Consequences

- `SCHEMA_VERSION` rises from 23 to 24 with additive optional fields (`Frame.timeline`, `commonProps.motion`, `VideoPaint`), so existing stored designs parse unchanged with zero data loss.
- All document writes to timelines, motion clips, motion paths, video trims, and audio clips go through Zod-validated commands in `packages/doc` (ADR-0004) and are exposed through the command catalog to `apps/mcp` agents.
- Animated layers that only change transforms, opacity, blur, or clip reveals reuse their cached static `SkPicture`; dynamic stroke trims and clip reveal paths are marked volatile and disposed immediately after drawing.
- Kinetic text animates cached `PlacedRun[]` via `TextBlob.MakeFromRSXformGlyphs`, preserving SkParagraph shaping and RTL reading order (ADR-0021).
