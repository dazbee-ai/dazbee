# Third-party notices

Code in Dazbee that is ported from other projects, libraries whose licence asks for a notice, model weights it starts from, and the illustration and artwork sets agents place, with the notice each project's licence asks to keep, or the licence each set's page gives.

## FigCraft

From https://github.com/storytold/figcraft at commit `be991533b0cc1891447d8ea48198abc87fdbc609`, used under its MIT licence.

- `packages/editor/src/gestures/hit-zones.ts`: where a press grabs the selection, ported from `handle_at_corners` in `crates/engine/src/canvas/tools/handles.rs`.
- `packages/renderer/src/draw/corners.ts`, `packages/editor/src/layers/radius.ts` and `packages/editor/src/gestures/select/radius-drag.ts`: the corners a radius dot rounds, where it sits on its corner's bisector and the radius a drag sets, ported from `corner`, `corners`, `top`, `Corner::handle` and `Corner::radius` in `crates/engine/src/canvas/shape_handles.rs`.
- `packages/editor/src/gestures/guides/guide-drag.ts`: a frame's guides dragged out of the rulers, moved, copied with Alt, removed on their ruler, picked and nudged, after `input` in `crates/ui-egui/src/canvas/guides.rs` and `guide_key` in `crates/engine/src/canvas/tools/keys.rs`.
- `packages/renderer/src/layout-lines.ts` and the wrapping and limits in `packages/renderer/src/layout.ts`: a size held between a layer's least and most, a flow broken into wrapped lines, filling layers sharing a line by turns, and the room across shared among the lines, ported from `clamp_size`, `flow_lines`, `distribute`, `align_flow_lines` and `layout_frame` in `crates/layout/src/lib.rs`.
- `packages/doc/src/wrap-lines.ts`: the lines a wrapping flow's layers are drawn on, read from where they are drawn, ported from `wrap_rows` in `crates/engine/src/canvas/drop.rs`.
- `packages/editor/src/gestures/select/flow-place.ts` (`linePlace`): the place a point puts dragged layers in a wrapping flow, ported from `wrap_slot` and `wrap_slot_rows` in `crates/engine/src/canvas/drop.rs`.
- `packages/svg/src/filters.ts`: an SVG filter worked out symbolically and read as drop shadows, inner shadows and a layer blur, ported from `crates/svg/src/import/fx.rs`.
- `packages/doc/src/agent/batch.ts`: step references in an agent batch, each named step's result taken whole or through a key or slash path, ported from `BatchScope::reference`, `lookup` and `walk` in `crates/engine/src/automation/batch.rs`.
- `packages/doc/src/agent/tree.ts`: a frame's layers as an outline of ids, names, types, whether each shows and its text cut at 120 characters, with the props asked for, after `InspectOptions` and `text_props` in `crates/engine/src/automation/inspect.rs`, and long lists of layers cut to a size budget by bisection, after `children_window` in `crates/mcp/src/tools.rs`.
- `packages/export/src/agent-render.ts`: a frame drawn for an agent at the scale that fits its longer side to 1600 pixels by default, from 16 to 8192, and never past 2, after `screenshot` in `crates/mcp/src/tools.rs` and `screenshot_png` in `crates/mcp/src/headless.rs`.
- `packages/svg/src/patterns.ts`: a pattern of one picture read as an image paint, fill, fit or cropped where one copy shows and tiled at a scale where it repeats, ported from `pattern` and `lone_image` in `crates/svg/src/import/paint.rs`.
- `packages/schema/src/typography.ts`: letter spacing in pixels or as a percentage of the font size, and what makes a feature tag, ported from `LetterSpacing`, its `resolve` and `valid_feature_tag` in `crates/doc/src/text.rs`.
- `apps/web/lib/editor/font-features.ts`: the OpenType features the Text tab offers, each with whether fonts turn it on by default, from `FEATURES` in `crates/ui-egui/src/panels/typography.rs`.
- `packages/renderer/src/text/small-caps.ts`: small caps made up from capitals at 72% of the size where a font has none, ported from `shape_segment` and `SMALL_CAP_SCALE` in `crates/text/src/layout.rs`.
- `apps/web/lib/editor/letter-spacing.ts`: letter spacing typed as `2%` or `1.5px`, a bare value keeping its unit, after `parse_letter_spacing` in `crates/ui-egui/src/panels/typography/spacing.rs`.
- `packages/renderer/src/text/wrap-style.ts`: Balance as the narrowest width that adds no line and breaks no word, and Pretty ending one of the three lines before a lone last word a word or up to three early, after `restyle_breaks` in `crates/text/src/layout.rs`.

```text
MIT License

Copyright (c) 2026 ArtCraft Team and the FigCraft contributors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## timm's `convnext_atto.d2_in1k` weights

The text matcher's model, `text-model.onnx` in the release `packages/matchers/src/release.json` names, served at `/matchers/<sha256>.bin`, is a ConvNeXt-Atto that started from timm's `convnext_atto.d2_in1k` weights (https://huggingface.co/timm/convnext_atto.d2_in1k) and was then trained further on drawn font samples, so its weights are changed from the original. timm's code (https://github.com/huggingface/pytorch-image-models) is under the Apache License, Version 2.0 (https://www.apache.org/licenses/LICENSE-2.0).

The model card, read again on 2026-11-22, says in its header `license: apache-2.0` and `datasets: imagenet-1k`, and in its text: "A ConvNeXt image classification model. Trained in `timm` on ImageNet-1k by Ross Wightman." It names the paper "A ConvNet for the 2020s" (Liu, Mao, Wu, Feichtenhofer, Darrell and Xie, CVPR 2022) and asks timm to be cited as Ross Wightman, "PyTorch Image Models", 2019, doi:10.5281/zenodo.4414861.

The weights were trained on ImageNet-1k, whose terms of access let a researcher "use the Database only for non-commercial research and educational purposes". Whether those terms reach weights trained on it is not settled; the owner accepted that grey area for the model's accuracy on 2026-11-22 (ADR-0020). A model trained without ImageNet weights replaces it if that changes.

## harfbuzzjs

harfbuzzjs 1.6.4 (https://github.com/harfbuzz/harfbuzzjs), used under its MIT licence: `packages/fonts/src/match-copy.ts` cuts each Google face to its match copy with the HarfBuzz subsetter that harfbuzzjs builds as WebAssembly (`harfbuzz-subset.wasm`). HarfBuzz itself (https://github.com/harfbuzz/harfbuzz), which that WebAssembly is built from, is under the "Old MIT" licence in its `COPYING`, quoted after harfbuzzjs's.

```text
MIT License

Copyright (c) 2019-2026 The harfbuzzjs project authors

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

```text
HarfBuzz is licensed under the so-called "Old MIT" license.  Details follow.
For parts of HarfBuzz that are licensed under different licenses see individual
files names COPYING in subdirectories where applicable.

Copyright © 2010-2022  Google, Inc.
Copyright © 2015-2020  Ebrahim Byagowi
Copyright © 2019,2020  Facebook, Inc.
Copyright © 2012,2015  Mozilla Foundation
Copyright © 2011  Codethink Limited
Copyright © 2008,2010  Nokia Corporation and/or its subsidiary(-ies)
Copyright © 2009  Keith Stribley
Copyright © 2011  Martin Hosken and SIL International
Copyright © 2007  Chris Wilson
Copyright © 2005,2006,2020,2021,2022,2023  Behdad Esfahbod
Copyright © 2004,2007,2008,2009,2010,2013,2021,2022,2023  Red Hat, Inc.
Copyright © 1998-2005  David Turner and Werner Lemberg
Copyright © 2016  Igalia S.L.
Copyright © 2022  Matthias Clasen
Copyright © 2018,2021  Khaled Hosny
Copyright © 2018,2019,2020  Adobe, Inc
Copyright © 2013-2015  Alexei Podtelezhnikov

For full copyright notices consult the individual files in the package.


Permission is hereby granted, without written agreement and without
license or royalty fees, to use, copy, modify, and distribute this
software and its documentation for any purpose, provided that the
above copyright notice and the following two paragraphs appear in
all copies of this software.

IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE TO ANY PARTY FOR
DIRECT, INDIRECT, SPECIAL, INCIDENTAL, OR CONSEQUENTIAL DAMAGES
ARISING OUT OF THE USE OF THIS SOFTWARE AND ITS DOCUMENTATION, EVEN
IF THE COPYRIGHT HOLDER HAS BEEN ADVISED OF THE POSSIBILITY OF SUCH
DAMAGE.

THE COPYRIGHT HOLDER SPECIFICALLY DISCLAIMS ANY WARRANTIES, INCLUDING,
BUT NOT LIMITED TO, THE IMPLIED WARRANTIES OF MERCHANTABILITY AND
FITNESS FOR A PARTICULAR PURPOSE.  THE SOFTWARE PROVIDED HEREUNDER IS
ON AN "AS IS" BASIS, AND THE COPYRIGHT HOLDER HAS NO OBLIGATION TO
PROVIDE MAINTENANCE, SUPPORT, UPDATES, ENHANCEMENTS, OR MODIFICATIONS.
```

## Illustrations

The scene illustrations agents place with `place_graphic` (`packages/graphics`, listed in `packages/graphics/src/illustrations.json`; the files sit in Dazbee's storage, not in this repository). The app's third-party notices page (`/notices`) lists each set with its licence in full, from `packages/graphics/src/illustration-notices.json`.

### unDraw

unDraw (https://undraw.co), by Katerina Limpitsouni, taken from the GitHub repository balazser/undraw-svg-collection (https://github.com/balazser/undraw-svg-collection) at commit `9c02f9893198f7bce6e514be2de2b6c544775ab1`, which copies the illustrations from unDraw and marks its repository MIT. unDraw's licence, read at https://undraw.co/license on 2026-11-22:

```text
Copyright 2026 Katerina Limpitsouni

All images, assets and vectors published on unDraw can be used for free. You can use them for noncommercial and commercial purposes. You do not need to ask permission from or provide credit to the creator or unDraw.

More precisely, unDraw grants you an nonexclusive, worldwide copyright license to download, copy, modify, distribute, perform, and use the assets provided from unDraw for free, including for commercial purposes, without permission from or attributing the creator or unDraw. This license does not include the right to compile assets, vectors or images from unDraw to replicate a similar or competing service, in any form or distribute the assets in packs or otherwise. This extends to automated and non-automated ways to link, embed, scrape, search or download the assets included on the website without our consent.

Additionally, this license explicitly prohibits the use of unDraw assets, vectors, and images for training, fine-tuning, or developing artificial intelligence, machine learning models, or similar technologies. This includes but is not limited to:

Using the assets as training data for generative AI models

Incorporating the assets into machine learning datasets

Fine-tuning a machine learning model

Using the assets to train, validate, or test AI systems

Any automated processing of the assets for AI/ML model development

Any such use requires separate explicit written permission from unDraw.

Regarding brand logos that are included:

Are registered trademarks of their respected owners. Are included on a promotional basis and do not represent an association with unDraw or its users. Do not indicate any kind of endorsement of the trademark holder towards unDraw, nor vice versa. Are provided with the sole purpose to represent the actual brand/service/company that has registered the trademark and must not be used otherwise.
```

### ManyPixels Chromablue and ManyPixels Birdview

The Chromablue and Birdview styles of the ManyPixels gallery (https://www.manypixels.co/gallery), by MANYPIXELS PTE LTD, taken from the SVG files the gallery offers, read on 2026-11-22. The gallery's licence, read at https://www.manypixels.co/gallery on 2026-11-22:

```text
Copyright 2020 MANYPIXELS PTE LTD

All images, assets and vectors published on ManyPixels can be used for free. You can use them for noncommercial and commercial purposes. You do not need to ask permission from or provide credit to the creator or ManyPixels.

More precisely, ManyPixels grants you an nonexclusive, worldwide copyright license to download, copy, modify, distribute, perform, and use the assets provided from ManyPixels for free, including for commercial purposes, without permission from or attributing the creator or ManyPixels. This license does not include the right to compile assets, vectors or images from ManyPixels to replicate a similar or competing service, in any form or distribute the assets in packs or otherwise. This extends to automated and non-automated ways to link, embed.

## ONNX Runtime Web

ONNX Runtime Web 1.31.1 (https://github.com/microsoft/onnxruntime), used under its MIT licence: the text matcher's workers (`packages/editor/src/matching/match-worker.ts`) run its model with the npm package `onnxruntime-web`, its JavaScript bundled into the app and its WebAssembly-only build, `ort-wasm-simd-threaded.wasm`, served from `/vendor/onnxruntime/<version>/`. The third-party code built into that WebAssembly is listed with its licences in ONNX Runtime's `ThirdPartyNotices.txt` (https://github.com/microsoft/onnxruntime/blob/v1.31.1/ThirdPartyNotices.txt).

```text
MIT License

Copyright (c) Microsoft Corporation

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## Artwork

The objects, 3D objects, shapes, hand-drawn accents, effects and backgrounds agents place with `place_graphic` (`packages/graphics`, listed in `packages/graphics/src/artwork.json`; the files sit in Dazbee's storage, not in this repository). The app's third-party notices page (`/notices`) lists each set with its creator, linking to their site, and its licence in full, from `packages/graphics/src/artwork-notices.json`, which also quotes the Creative Commons legal code of each CC set. For the CC BY sets (Streamline, dddoodle) this is the credit their licence asks for.

### Streamline Kameleon

Streamline Kameleon (https://www.streamlinehq.com/icons/kameleon), by Streamline (https://www.streamlinehq.com). Used under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Dazbee takes the files from the GitHub repository webalys-hq/streamline-vectors at commit 52d750c.

Then the Creative Commons Attribution 4.0 International legal code (https://creativecommons.org/licenses/by/4.0/legalcode), quoted in full on `/notices`.

### Streamline Plump

Streamline Plump (https://www.streamlinehq.com/icons/plump), by Streamline (https://www.streamlinehq.com). Used under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Dazbee takes the files from the GitHub repository webalys-hq/streamline-vectors at commit 52d750c.

Then the Creative Commons Attribution 4.0 International legal code (https://creativecommons.org/licenses/by/4.0/legalcode), quoted in full on `/notices`.

### Streamline Freehand

Streamline Freehand (https://www.streamlinehq.com/icons/freehand-sets), by Streamline (https://www.streamlinehq.com). Used under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Dazbee takes the files from the GitHub repository webalys-hq/streamline-vectors at commit 52d750c.

Then the Creative Commons Attribution 4.0 International legal code (https://creativecommons.org/licenses/by/4.0/legalcode), quoted in full on `/notices`.

### Streamline Stickies

Streamline Stickies (https://www.streamlinehq.com/icons/stickies), by Streamline (https://www.streamlinehq.com). Used under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Dazbee takes the files from the GitHub repository webalys-hq/streamline-vectors at commit 52d750c.

Then the Creative Commons Attribution 4.0 International legal code (https://creativecommons.org/licenses/by/4.0/legalcode), quoted in full on `/notices`.

### 3dicons

3dicons (https://3dicons.co), by Vijay Verma (https://3dicons.co). Used under CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/). Dazbee takes the files from https://pub-821312cfd07a4061bf7b99c1f23ed29b.r2.dev/v1/, as the GitHub repository realvjy/3dicons at commit 8884d59 lists them.

Its repository's licence file is the Creative Commons CC0 1.0 Universal legal code (https://creativecommons.org/publicdomain/zero/1.0/legalcode), quoted in full on `/notices`.

### Coolshapes

Coolshapes (https://coolshap.es), by Coolshapes (https://coolshap.es). Used under MIT (https://github.com/realvjy/coolshapes/blob/main/LICENSE.md). Dazbee takes the files from the GitHub repository realvjy/coolshapes at commit de6c8f9.

```text
MIT License

Copyright (c) 2024 Coolshapes | coolshap.es

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

### dddoodle

dddoodle (https://www.fffuel.co/dddoodle/), by fffuel (https://www.fffuel.co). Used under CC BY 4.0 (https://creativecommons.org/licenses/by/4.0/). Dazbee takes the files from the pack https://www.fffuel.co/files/dddoodle-pack.zip as read on 2026-11-22.

```text
Thanks for downloading dddoodle!

This pack is licensed under the terms of the Creative Commons Attribution license: https://creativecommons.org/licenses/by/4.0/

Have fun and feel free to share what you create with me here: https://fffuel.co/contact/

Cheers! ✨
Seb
```

Then the Creative Commons Attribution 4.0 International legal code (https://creativecommons.org/licenses/by/4.0/legalcode), quoted in full on `/notices`.

### Kenney Particle Pack

Kenney Particle Pack (https://kenney.nl/assets/particle-pack), by Kenney (https://kenney.nl). Used under CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/). Dazbee takes the files from the GitHub repository Calinou/kenney-particle-pack at commit ab70866.

```text
Particle Pack (1.1)

	by Kenney Vleugels (Kenney.nl)

	Additional credit for creating filter templates:
	Indigo Ray, Craig Nisbet, Zoltan Erdokovy, Heliagon, ThreeDee, Killst4r and Tim2501

			------------------------------

	License (Creative Commons Zero, CC0)
	http://creativecommons.org/publicdomain/zero/1.0/

	You may use these assets in personal and commercial projects.
	Credit (Kenney or www.kenney.nl) would be nice but is not mandatory.

			------------------------------

	Donate:   http://support.kenney.nl
	Request:  http://request.kenney.nl

	Follow on Twitter for updates: @KenneyNL (www.twitter.com/kenneynl)
```

Then the Creative Commons CC0 1.0 Universal legal code (https://creativecommons.org/publicdomain/zero/1.0/legalcode), quoted in full on `/notices`.

### Kenney Smoke Particles

Kenney Smoke Particles (https://kenney.nl/assets/smoke-particles), by Kenney (https://kenney.nl). Used under CC0 1.0 (https://creativecommons.org/publicdomain/zero/1.0/). Dazbee takes the files from https://raw.githubusercontent.com/Poipoise/Deadly-Faith/ea19f5b3ce8c4c01027b2fb9389f82cf293779c1/kenney_smoke-particles/PNG/, as the GitHub repository Poipoise/Deadly-Faith at commit ea19f5b lists them.

Kenney’s page for the pack, https://kenney.nl/assets/smoke-particles, read on 2026-11-22, gives its licence as “Creative Commons CC0”. The copy Dazbee takes the files from ships no licence file.

Then the Creative Commons CC0 1.0 Universal legal code (https://creativecommons.org/publicdomain/zero/1.0/legalcode), quoted in full on `/notices`.

### Pattern Monster

Pattern Monster (https://pattern.monster), by Pattern Monster (https://pattern.monster). Used under MIT (https://github.com/catchspider2002/svelte-svg-patterns/blob/master/LICENSE.md). Dazbee takes the files from the GitHub repository catchspider2002/svelte-svg-patterns at commit 803e30b.

```text
MIT License

Copyright (c) 2020 - 2023 pattern.monster

Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated documentation files (the "Software"), to deal in the Software without restriction, including without limitation the rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to permit persons to whom the Software is furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
```

## gifenc

gifenc 1.0.3 (https://github.com/mattdesl/gifenc), used under its MIT licence: `packages/export/src/video-export.ts` quantizes and encodes animated GIF exports on the CPU surface with the npm package `gifenc`.

```text
The MIT License (MIT)
Copyright (c) 2017 Matt DesLauriers

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM,
DAMAGES OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR
OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE
OR OTHER DEALINGS IN THE SOFTWARE.
```

## mp4-muxer

mp4-muxer 5.2.2 (https://github.com/Vanilagy/mp4-muxer), used under its MIT licence: `packages/export/src/video-export.ts` muxes WebCodecs video and audio chunks into MP4 files with the npm package `mp4-muxer`.

```text
MIT License

Copyright (c) 2023 Vanilagy

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## webm-muxer

webm-muxer 5.1.4 (https://github.com/Vanilagy/webm-muxer), used under its MIT licence: `packages/export/src/video-export.ts` muxes WebCodecs video and audio chunks into WebM files with the npm package `webm-muxer`.

```text
MIT License

Copyright (c) 2022 Vanilagy

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
```

## UI Fonts

### Inter (`@fontsource-variable/inter`)

`@fontsource-variable/inter` 5.3.1 (https://fontsource.org/fonts/inter, from https://github.com/rsms/inter), used under the SIL Open Font License 1.1: self-hosted in `apps/web` for UI body copy.

```text
Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter) Inter-Italic[opsz,wght].ttf: Copyright 2016 The Inter Project Authors (https://github.com/rsms/inter)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES
OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR
FROM OTHER DEALINGS IN THE FONT SOFTWARE.
```

### Nunito (`@fontsource-variable/nunito`)

`@fontsource-variable/nunito` 5.3.1 (https://fontsource.org/fonts/nunito, from https://github.com/googlefonts/nunito), used under the SIL Open Font License 1.1: self-hosted in `apps/web` for UI display headings.

```text
Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito) Nunito-Italic[wght].ttf: Copyright 2014 The Nunito Project Authors (https://github.com/googlefonts/nunito)

This Font Software is licensed under the SIL Open Font License, Version 1.1.
This license is copied below, and is also available with a FAQ at:
http://scripts.sil.org/OFL


-----------------------------------------------------------
SIL OPEN FONT LICENSE Version 1.1 - 26 February 2007
-----------------------------------------------------------

PREAMBLE
The goals of the Open Font License (OFL) are to stimulate worldwide
development of collaborative font projects, to support the font creation
efforts of academic and linguistic communities, and to provide a free and
open framework in which fonts may be shared and improved in partnership
with others.

The OFL allows the licensed fonts to be used, studied, modified and
redistributed freely as long as they are not sold by themselves. The
fonts, including any derivative works, can be bundled, embedded,
redistributed and/or sold with any software provided that any reserved
names are not used by derivative works. The fonts and derivatives,
however, cannot be released under any other type of license. The
requirement for fonts to remain under this license does not apply
to any document created using the fonts or their derivatives.

DEFINITIONS
"Font Software" refers to the set of files released by the Copyright
Holder(s) under this license and clearly marked as such. This may
include source files, build scripts and documentation.

"Reserved Font Name" refers to any names specified as such after the
copyright statement(s).

"Original Version" refers to the collection of Font Software components as
distributed by the Copyright Holder(s).

"Modified Version" refers to any derivative made by adding to, deleting,
or substituting -- in part or in whole -- any of the components of the
Original Version, by changing formats or by porting the Font Software to a
new environment.

"Author" refers to any designer, engineer, programmer, technical
writer or other person who contributed to the Font Software.

PERMISSION & CONDITIONS
Permission is hereby granted, free of charge, to any person obtaining
a copy of the Font Software, to use, study, copy, merge, embed, modify,
redistribute, and sell modified and unmodified copies of the Font
Software, subject to the following conditions:

1) Neither the Font Software nor any of its individual components,
in Original or Modified Versions, may be sold by itself.

2) Original or Modified Versions of the Font Software may be bundled,
redistributed and/or sold with any software, provided that each copy
contains the above copyright notice and this license. These can be
included either as stand-alone text files, human-readable headers or
in the appropriate machine-readable metadata fields within text or
binary files as long as those fields can be easily viewed by the user.

3) No Modified Version of the Font Software may use the Reserved Font
Name(s) unless explicit written permission is granted by the corresponding
Copyright Holder. This restriction only applies to the primary font name as
presented to the users.

4) The name(s) of the Copyright Holder(s) or the Author(s) of the Font
Software shall not be used to promote, endorse or advertise any
Modified Version, except to acknowledge the contribution(s) of the
Copyright Holder(s) and the Author(s) or with their explicit written
permission.

5) The Font Software, modified or unmodified, in part or in whole,
must be distributed entirely under this license, and must not be
distributed under any other license. The requirement for fonts to
remain under this license does not apply to any document created
using the Font Software.

TERMINATION
This license becomes null and void if any of the above conditions are
not met.

DISCLAIMER
THE FONT SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND,
EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF
MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT.
IN NO EVENT SHALL THE COPYRIGHT HOLDER BE LIABLE FOR ANY CLAIM, DAMAGES
OR OTHER LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE,
ARISING FROM, OUT OF THE USE OR INABILITY TO USE THE FONT SOFTWARE OR
FROM OTHER DEALINGS IN THE FONT SOFTWARE.
```
