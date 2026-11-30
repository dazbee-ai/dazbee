"""Optional GPU high-res prompted object matter (MultiMatte) for leaked-backdrop-slab de-baking.

When Ming leaks an opaque floor or backdrop slab onto a cutout layer (e.g. a grey floor slab around chair legs,
a beige panel under a person, or an orange table puddle under a croissant), `cleanup.py` invokes this callback
ONLY on cutout layers where the cheap photometric pre-filter detects a leaked opaque backdrop slab.

Model:
  - `feyninc/multimatte` (Apache-2.0, ungated, SAM 3 continuous-opacity alpha LoRA via `nobg`,
    ~3.8 GB VRAM, ~520 ms per flagged layer, box-prompted on a padded crop for razor-sharp zero-halo edges).
"""

from __future__ import annotations

import os

import cv2
import numpy as np
from PIL import Image

from .cleanup import SegmentObjectFn

DEFAULT_SLAB_MODEL = "feyninc/multimatte"


def load_slab_segmenter(model_id: str | None = None, device: str = "cuda") -> SegmentObjectFn | None:
    """Load the MultiMatte prompted object matter on `device`; returns None if unavailable."""
    repo = model_id or os.environ.get("SLAB_MODEL_ID") or DEFAULT_SLAB_MODEL
    try:
        import torch
        from nobg import AutoModel, AutoProcessor
    except ImportError:
        return None

    if device == "cuda" and not torch.cuda.is_available():
        device = "cpu"

    try:
        model = AutoModel.from_pretrained(repo).to(device).eval()
        processor = AutoProcessor.from_pretrained(repo)
    except Exception as exc:
        if repo != DEFAULT_SLAB_MODEL:
            try:
                model = AutoModel.from_pretrained(DEFAULT_SLAB_MODEL).to(device).eval()
                processor = AutoProcessor.from_pretrained(DEFAULT_SLAB_MODEL)
            except Exception as fallback_exc:
                print(f"[slab_segmenter] skipping {repo} ({exc}) and fallback {DEFAULT_SLAB_MODEL}: {fallback_exc}")
                return None
        else:
            print(f"[slab_segmenter] skipping {repo}: {exc}")
            return None

    def segment(rgb_u8: np.ndarray, box_xyxy: tuple[int, int, int, int], name: str) -> np.ndarray | None:
        h, w = rgb_u8.shape[:2]
        x0, y0, x1, y1 = box_xyxy
        if x1 <= x0 or y1 <= y0:
            return None
        pad = max(64, int(0.18 * max(x1 - x0, y1 - y0)))
        cx0, cy0 = max(0, x0 - pad), max(0, y0 - pad)
        cx1, cy1 = min(w, x1 + pad), min(h, y1 + pad)
        crop_im = Image.fromarray(rgb_u8[cy0:cy1, cx0:cx1], mode="RGB")
        crop_box = [float(x0 - cx0), float(y0 - cy0), float(x1 - cx0), float(y1 - cy0)]
        try:
            with torch.inference_mode():
                alpha = np.asarray(
                    model.predict(processor, crop_im, prompt=None, boxes=[crop_box], return_type="alpha"),
                    dtype=np.float32,
                )
            ch, cw = cy1 - cy0, cx1 - cx0
            if alpha.shape != (ch, cw):
                alpha = cv2.resize(alpha, (cw, ch), interpolation=cv2.INTER_LINEAR)
            out = np.zeros((h, w), dtype=np.float32)
            out[cy0:cy1, cx0:cx1] = np.clip(alpha, 0.0, 1.0)
            return out
        except Exception as exc:
            print(f"[slab_segmenter] multimatte predict failed for {name!r}: {exc}")
            return None

    return segment
