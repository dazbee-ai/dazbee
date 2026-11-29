"""Ming's weights as Comfy-Org repackaged them for ComfyUI, at a fixed commit, plus the Apache-2.0 MultiMatte
slab-cleaner weights used to de-bake leaked opaque backdrop slabs on cut-outs with zero halo.

`download` and `download_slab_matter` run once as separate steps of the app image's build so changing the slab cleaner
keeps Ming's heavyweight layer cached.
"""

from pathlib import Path

COMFYUI = Path("/comfyui")

REPO = "Comfy-Org/Ming-Image"
REVISION = "93804ff3747517a318969c5f61b25a57daefe09f"

DIFFUSION_MODEL = "ming_image_0.1_design_layer_bf16.safetensors"
TEXT_ENCODER = "ming_image_0.1_ling_mini_2.0_layer_int8_convrot.safetensors"
VAE = "ming_image_vae_bf16.safetensors"

# Each file by the folder of ComfyUI's models it goes in, which is also its folder in the repo.
FILES = {"diffusion_models": DIFFUSION_MODEL, "text_encoders": TEXT_ENCODER, "vae": VAE}

# Apache-2.0 ungated MultiMatte (SAM 3 continuous-opacity alpha LoRA, 3.8 GB VRAM, ~520 ms per flagged layer)
# baked into the Modal image & GPU snapshot for zero-halo leaked-backdrop-slab de-baking.
SLAB_MATTER_REPO = "feyninc/multimatte"
SLAB_MATTER_DIR = Path("/models/multimatte")


def download() -> None:
    """Puts each Ming file in its folder of ComfyUI's models."""
    import shutil

    from huggingface_hub import hf_hub_download

    for folder, name in FILES.items():
        path = hf_hub_download(REPO, f"{folder}/{name}", revision=REVISION, local_dir="/weights")
        target = COMFYUI / "models" / folder / name
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.move(path, target)
    shutil.rmtree("/weights", ignore_errors=True)


def download_slab_matter() -> None:
    """Downloads MultiMatte (Apache-2.0) locally so containers start from snapshot with zero runtime HF calls."""
    from huggingface_hub import snapshot_download

    SLAB_MATTER_DIR.mkdir(parents=True, exist_ok=True)
    snapshot_download(SLAB_MATTER_REPO, local_dir=str(SLAB_MATTER_DIR))
