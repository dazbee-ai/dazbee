"""Ming's weights as Comfy-Org repackaged them for ComfyUI, at a fixed commit, plus:
- Apache-2.0 MultiMatte (`feyninc/multimatte`) for zero-halo leaked-backdrop-slab de-baking.
- Pre-merged BF16 `FLUX.1-Fill-dev` (`ObjectRemovalFluxFill v2` + `FLUX.1-Turbo-Alpha`) with a precomputed 2 MB
  text conditioning tensor (`0 GB` CLIP/T5 RAM & VRAM, zero runtime LoRA backup VRAM doubling) for auto-adaptive
  backdrop cleaning inside ComfyUI.

Each download/prepare helper runs as its own step of the Modal image build so changes downstream keep Ming's
heavyweight layer cached.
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

# Pre-merged BF16 FLUX.1-Fill-dev backdrop cleaner weights & precomputed conditioning tensor.
FLUX_REPO = "black-forest-labs/FLUX.1-Fill-dev"
FLUX_BASE_UNET = "flux1-fill-dev.safetensors"
FLUX_MERGED_UNET = "flux1-fill-dev-merged.safetensors"
FLUX_VAE = "ae.safetensors"
FLUX_OBJ_REMOVE_LORA = ("lrzjason/ObjectRemovalFluxFill", "removal_timestep_alpha-2-1740.safetensors")
FLUX_TURBO_LORA = ("alimama-creative/FLUX.1-Turbo-Alpha", "diffusion_pytorch_model.safetensors")
FLUX_TEXT_ENCODERS_REPO = "comfyanonymous/flux_text_encoders"
FLUX_CLIP_L = "clip_l.safetensors"
FLUX_T5_XXL = "t5xxl_fp8_e4m3fn_scaled.safetensors"
FLUX_COND_PATH = COMFYUI / "models" / "flux_fill_cond.pt"
FLUX_PROMPT = "remove object, clean empty seamless background"

PRECOMPUTED_NODE_CODE = '''"""Loads precomputed Flux conditioning tensor from disk (0 GB CLIP/T5 RAM & VRAM)."""

import torch


class LoadPrecomputedConditioning:
    @classmethod
    def INPUT_TYPES(cls):
        return {"required": {"path": ("STRING", {"default": "/comfyui/models/flux_fill_cond.pt"})}}

    RETURN_TYPES = ("CONDITIONING",)
    FUNCTION = "load"
    CATEGORY = "conditioning"

    def load(self, path):
        cond = torch.load(path, map_location="cpu", weights_only=False)
        return (cond,)


NODE_CLASS_MAPPINGS = {"LoadPrecomputedConditioning": LoadPrecomputedConditioning}
NODE_DISPLAY_NAME_MAPPINGS = {"LoadPrecomputedConditioning": "Load Precomputed Conditioning"}
'''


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
    """Downloads MultiMatte (Apache-2.0) into the local Hugging Face cache so `nobg` loads offline with zero
    runtime HF calls."""
    from huggingface_hub import snapshot_download

    snapshot_download(SLAB_MATTER_REPO)


def download_flux() -> None:
    """Downloads FLUX.1-Fill-dev base UNet, VAE, and both object-removal / 8-step turbo LoRAs."""
    import os
    import shutil

    from huggingface_hub import hf_hub_download

    token = os.environ.get("HF_TOKEN") or None
    specs = [
        (FLUX_REPO, FLUX_BASE_UNET, COMFYUI / "models" / "diffusion_models" / FLUX_BASE_UNET),
        (FLUX_REPO, FLUX_VAE, COMFYUI / "models" / "vae" / FLUX_VAE),
        (
            FLUX_OBJ_REMOVE_LORA[0],
            FLUX_OBJ_REMOVE_LORA[1],
            COMFYUI / "models" / "loras" / "flux_obj_remove.safetensors",
        ),
        (FLUX_TURBO_LORA[0], FLUX_TURBO_LORA[1], COMFYUI / "models" / "loras" / "flux_turbo_alpha.safetensors"),
    ]
    for repo, filename, target in specs:
        target.parent.mkdir(parents=True, exist_ok=True)
        if not target.exists():
            src = hf_hub_download(repo, filename, token=token, local_dir="/flux_dl")
            shutil.move(src, target)
    shutil.rmtree("/flux_dl", ignore_errors=True)


def precompute_flux_cond() -> None:
    """Encodes `FLUX_PROMPT` once on CPU with CLIP-L + T5-XXL, saves the ~2 MB conditioning tensor to disk,
    removes the ~5.5 GB text encoders, and installs the `LoadPrecomputedConditioning` ComfyUI custom node."""
    import os
    import shutil
    import sys

    import torch
    from huggingface_hub import hf_hub_download

    enc_dir = Path("/tmp/flux_enc")
    enc_dir.mkdir(parents=True, exist_ok=True)
    clip_path = hf_hub_download(FLUX_TEXT_ENCODERS_REPO, FLUX_CLIP_L, local_dir=str(enc_dir))
    t5_path = hf_hub_download(FLUX_TEXT_ENCODERS_REPO, FLUX_T5_XXL, local_dir=str(enc_dir))

    os.environ["CUDA_VISIBLE_DEVICES"] = ""
    sys.argv = ["comfy", "--cpu"]
    if str(COMFYUI) not in sys.path:
        sys.path.insert(0, str(COMFYUI))
    import comfy.cli_args

    comfy.cli_args.args.cpu = True
    import comfy.sd

    clip = comfy.sd.load_clip(
        ckpt_paths=[clip_path, t5_path],
        clip_type=comfy.sd.CLIPType.FLUX,
        model_options={"load_device": torch.device("cpu"), "offload_device": torch.device("cpu")},
    )
    tokens = clip.tokenize(FLUX_PROMPT)
    cond, pooled = clip.encode_from_tokens(tokens, return_pooled=True)
    cond_obj = [[cond.detach().cpu().to(torch.bfloat16), {"pooled_output": pooled.detach().cpu().to(torch.bfloat16)}]]
    FLUX_COND_PATH.parent.mkdir(parents=True, exist_ok=True)
    torch.save(cond_obj, str(FLUX_COND_PATH))

    shutil.rmtree(enc_dir, ignore_errors=True)

    node_dir = COMFYUI / "custom_nodes" / "precomputed_cond"
    node_dir.mkdir(parents=True, exist_ok=True)
    (node_dir / "__init__.py").write_text(PRECOMPUTED_NODE_CODE, encoding="utf-8")


def merge_flux_loras() -> None:
    """Pre-merges ObjectRemovalFluxFill v2 + FLUX.1-Turbo-Alpha into `flux1-fill-dev-merged.safetensors` in BF16 on
    CPU, then removes the unmerged base UNet and LoRA files. Eliminates runtime LoraLoader nodes and saves ~22 GB
    of GPU VRAM in ComfyUI `--highvram` mode."""
    import os
    import sys

    import torch
    from safetensors.torch import save_file

    os.environ["CUDA_VISIBLE_DEVICES"] = ""
    sys.argv = ["comfy", "--cpu"]
    if str(COMFYUI) not in sys.path:
        sys.path.insert(0, str(COMFYUI))
    import comfy.cli_args

    comfy.cli_args.args.cpu = True
    import comfy.sd
    import comfy.utils

    base_path = COMFYUI / "models" / "diffusion_models" / FLUX_BASE_UNET
    lora1_path = COMFYUI / "models" / "loras" / "flux_obj_remove.safetensors"
    lora2_path = COMFYUI / "models" / "loras" / "flux_turbo_alpha.safetensors"
    out_path = COMFYUI / "models" / "diffusion_models" / FLUX_MERGED_UNET

    mp = comfy.sd.load_diffusion_model(str(base_path))
    l1 = comfy.utils.load_torch_file(str(lora1_path), safe_load=True)
    mp, _ = comfy.sd.load_lora_for_models(mp, None, l1, 1.0, 0.0)
    del l1
    l2 = comfy.utils.load_torch_file(str(lora2_path), safe_load=True)
    mp, _ = comfy.sd.load_lora_for_models(mp, None, l2, 1.0, 0.0)
    del l2

    mp.patch_model(device_to=torch.device("cpu"))
    sd = {k: v.detach().cpu().to(torch.bfloat16).contiguous() for k, v in mp.model.diffusion_model.state_dict().items()}
    save_file(sd, str(out_path))

    # Drop unmerged base checkpoint + LoRAs so the Modal image stays ~24.5 GB leaner.
    base_path.unlink(missing_ok=True)
    lora1_path.unlink(missing_ok=True)
    lora2_path.unlink(missing_ok=True)
