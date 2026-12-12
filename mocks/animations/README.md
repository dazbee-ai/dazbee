# Animation mocks for the Dazbee editor

Each screen comes as a PNG and as a standalone HTML file (open it in a browser; it loads `app.css`, `fonts/` and `img/` beside it).

They were made on the real editor: the feature branch (commit 0e3ccf3) was run locally, a three-size design was opened, and the mocks were added on top of the live page with the app's own tokens (tokens.css), shared controls and iconoir icons. The canvas is a picture of the real render.

Screens (each `-light` and `-dark`):

1. motion-empty: Animate tab, the full library (In / Out / Loop / Path) for a layer with no animation yet
2. motion-list: the library with the layer's animations as chips above it; used tiles carry a check
3. motion-picker: the library on the Loop tab
4. motion-clip: an animation's settings, taking over the whole tab, with the ghost on the canvas
5. timeline: the timeline drawer, one bar per layer and one track per animation
6. timeline-audio: the timeline with a video fill and an audio track (Phase B)
7. motion-path: a motion path on the canvas and its settings
8. frame-motion: a picked frame's Animation settings and Animate everything
9. export-video, export-progress, export-still: the Export menu for video, while exporting, and a still from an animated frame

`scripts/` rebuilds them: `seed.py` makes the sample design through the local API, `up.sh` starts the local stack, `build.mjs` drives the editor with Playwright and injects `mock.js` and `mock.css`.
