#!/usr/bin/env python3
"""
ArtForAll — Production GPU Adversarial Feature-Space Poisoning Pipeline
=======================================================================

This script implements the full GPU-accelerated adversarial protection pipeline
against REAL pretrained vision backbones:
  - Optimization ensemble:
      1. CLIP ViT-L/14 (open_clip: 'ViT-L-14', pretrained='openai')
      2. SigLIP ViT-SO400M / Base (open_clip: 'ViT-B-16-SigLIP', pretrained='webli')
      3. Stable Diffusion VAE Encoder (diffusers: AutoencoderKL 'stabilityai/sd-vae-ft-mse')
  - Held-out verification ensemble (never seen during optimization):
      1. OpenCLIP ViT-B/32 ('ViT-B-32', pretrained='laion2b_s34b_b79k')
      2. DINOv2 ViT-S/14 (torch.hub: 'facebookresearch/dinov2', 'dinov2_vits14')

Features:
  - MI-FGSM / DI-FGSM / PGD iterative optimization in feature space
  - Untargeted (maximize cosine distance from original) or Targeted concept poisoning
  - Expectation over Transformation (EoT):
      * Differentiable 8x8 DCT JPEG compression (DiffJPEG with straight-through estimator)
      * Random resize & crop (DI-FGSM diversity)
      * Slight affine rotation & translation
      * Mild brightness/contrast/saturation jitter
  - Perceptual & structural constraints:
      * Strict L_inf budget (epsilon in [8/255, 16/255])
      * LPIPS perceptual loss penalty
      * Spatial Sobel + local-variance saliency mask (protects flat backgrounds)
  - Automated post-generation verification:
      * Held-out cosine similarity drop (clean & after JPEG Q75 + 512x512 resize)
      * PSNR (dB) and LPIPS score

Install dependencies:
  pip install torch torchvision open_clip_torch diffusers transformers lpips pillow kornia

Example usage:
  python scripts/adversarial_poison.py input.jpg output_protected.png \
      --algorithm di-fgsm --epsilon 12 --steps 60 --eot 4 --mode untargeted

  python scripts/adversarial_poison.py input.jpg output_targeted.png \
      --mode targeted --target-prompt "a plain blank concrete wall" --epsilon 14 --steps 80
"""

from __future__ import annotations

import argparse
import io
import json
import math
from dataclasses import dataclass
from pathlib import Path
from typing import Dict, List, Optional, Tuple

import numpy as np
from PIL import Image

import torch
import torch.nn as nn
import torch.nn.functional as F
import torchvision.transforms.functional as TF


# ---------------------------------------------------------------------------
# Differentiable JPEG (8x8 DCT + soft quantization with STE backward)
# ---------------------------------------------------------------------------

_BASE_LUMA_Q = torch.tensor(
    [
        [16, 11, 10, 16, 24, 40, 51, 61],
        [12, 12, 14, 19, 26, 58, 60, 55],
        [14, 13, 16, 24, 40, 57, 69, 56],
        [14, 17, 22, 29, 51, 87, 80, 62],
        [18, 22, 37, 56, 68, 109, 103, 77],
        [24, 35, 55, 64, 81, 104, 113, 92],
        [49, 64, 78, 87, 103, 121, 120, 101],
        [72, 92, 95, 98, 112, 100, 103, 99],
    ],
    dtype=torch.float32,
)


def _dct_matrix(n: int = 8) -> torch.Tensor:
    mat = torch.zeros((n, n), dtype=torch.float32)
    for u in range(n):
        alpha = (1.0 / math.sqrt(n)) if u == 0 else math.sqrt(2.0 / n)
        for x in range(n):
            mat[u, x] = alpha * math.cos(((2 * x + 1) * u * math.pi) / (2 * n))
    return mat


class DiffJPEG(nn.Module):
    """Differentiable approximation of JPEG compression using 8x8 DCT + soft rounding."""

    def __init__(self, device: torch.device):
        super().__init__()
        self.register_buffer("dct_mat", _dct_matrix(8).to(device))
        self.register_buffer("base_q", _BASE_LUMA_Q.to(device))

    def _quant_table(self, quality: int) -> torch.Tensor:
        q = max(10, min(99, int(quality)))
        scale = 5000.0 / q if q < 50 else 200.0 - 2.0 * q
        return torch.clamp(torch.floor((self.base_q * scale + 50.0) / 100.0), min=1.0)

    def forward(self, x: torch.Tensor, quality: int = 75) -> torch.Tensor:
        # x: [B, 3, H, W] in [0, 1]
        b, c, h, w = x.shape
        pad_h = (8 - h % 8) % 8
        pad_w = (8 - w % 8) % 8
        xp = F.pad(x, (0, pad_w, 0, pad_h), mode="reflect") if (pad_h or pad_w) else x
        hp, wp = xp.shape[-2:]

        # Reshape into 8x8 blocks: [B*C, num_blocks, 8, 8]
        blocks = (
            xp.mul(255.0)
            .sub(128.0)
            .view(b * c, hp // 8, 8, wp // 8, 8)
            .permute(0, 1, 3, 2, 4)
            .contiguous()
        )
        dct = self.dct_mat @ blocks @ self.dct_mat.T

        q_tbl = self._quant_table(quality).view(1, 1, 1, 8, 8)
        scaled = dct / q_tbl
        # Smooth differentiable rounding (Shin & Song, 2017)
        rounded = torch.round(scaled)
        quant = (rounded + (scaled - rounded) ** 3) * q_tbl
        # Straight-through estimator preserves clean gradients
        quant_ste = scaled * q_tbl + (quant - scaled * q_tbl).detach()

        recon = self.dct_mat.T @ quant_ste @ self.dct_mat
        recon = recon.permute(0, 1, 3, 2, 4).contiguous().view(b, c, hp, wp)
        recon = recon.add(128.0).div(255.0).clamp(0.0, 1.0)
        return recon[:, :, :h, :w]


# ---------------------------------------------------------------------------
# Spatial Saliency / Edge Masking (Sobel + local variance)
# ---------------------------------------------------------------------------

def compute_saliency_mask(img: torch.Tensor, floor: float = 0.22) -> torch.Tensor:
    """Computes [1, 1, H, W] edge + variance mask so flat areas stay clean."""
    lum = 0.299 * img[:, 0:1] + 0.587 * img[:, 1:2] + 0.114 * img[:, 2:3]
    sobel_x = torch.tensor([[-1, 0, 1], [-2, 0, 2], [-1, 0, 1]], dtype=img.dtype, device=img.device).view(1, 1, 3, 3)
    sobel_y = sobel_x.transpose(2, 3)
    gx = F.conv2d(F.pad(lum, (1, 1, 1, 1), mode="reflect"), sobel_x)
    gy = F.conv2d(F.pad(lum, (1, 1, 1, 1), mode="reflect"), sobel_y)
    edge = torch.sqrt(gx * gx + gy * gy + 1e-8)
    edge = edge / (edge.amax(dim=(2, 3), keepdim=True) + 1e-6)

    mean = F.avg_pool2d(F.pad(lum, (2, 2, 2, 2), mode="reflect"), 5, stride=1)
    sq_mean = F.avg_pool2d(F.pad(lum * lum, (2, 2, 2, 2), mode="reflect"), 5, stride=1)
    std = torch.sqrt((sq_mean - mean * mean).clamp(min=0.0) + 1e-8)
    std = std / (std.amax(dim=(2, 3), keepdim=True) + 1e-6)

    combined = (0.55 * torch.clamp(edge * 2.5, 0, 1) + 0.45 * torch.clamp(std * 2.4, 0, 1))
    smoothed = F.avg_pool2d(F.pad(combined, (1, 1, 1, 1), mode="reflect"), 3, stride=1)
    return floor + (1.0 - floor) * smoothed.clamp(0.0, 1.0).pow(0.8)


# ---------------------------------------------------------------------------
# Expectation over Transformation (EoT)
# ---------------------------------------------------------------------------

def apply_eot(x: torch.Tensor, diff_jpeg: DiffJPEG, diverse_resize: bool = True) -> torch.Tensor:
    """Random differentiable resize/crop, rotation, color jitter, and DiffJPEG."""
    _, _, h, w = x.shape
    out = x

    # Random resize/crop (DI-FGSM diversity)
    if diverse_resize and torch.rand(1).item() < 0.85:
        scale = float(torch.empty(1).uniform_(0.84, 1.0).item())
        nh = max(64, int(round(h * scale)))
        nw = max(64, int(round(w * scale)))
        out = F.interpolate(out, size=(nh, nw), mode="bilinear", align_corners=False)
        pad_top = int(torch.randint(0, h - nh + 1, (1,)).item()) if h > nh else 0
        pad_left = int(torch.randint(0, w - nw + 1, (1,)).item()) if w > nw else 0
        out = F.pad(out, (pad_left, w - nw - pad_left, pad_top, h - nh - pad_top), mode="reflect")

    # Mild affine rotation & shift
    if torch.rand(1).item() < 0.7:
        angle = float(torch.empty(1).uniform_(-4.5, 4.5).item())
        rad = math.radians(angle)
        tx = float(torch.empty(1).uniform_(-0.04, 0.04).item())
        ty = float(torch.empty(1).uniform_(-0.04, 0.04).item())
        theta = torch.tensor(
            [[math.cos(rad), -math.sin(rad), tx], [math.sin(rad), math.cos(rad), ty]],
            dtype=out.dtype,
            device=out.device,
        ).unsqueeze(0).expand(out.shape[0], -1, -1)
        grid = F.affine_grid(theta, out.size(), align_corners=False)
        out = F.grid_sample(out, grid, mode="bilinear", padding_mode="reflection", align_corners=False)

    # Mild color jitter
    if torch.rand(1).item() < 0.7:
        brightness = float(torch.empty(1).uniform_(0.94, 1.06).item())
        contrast = float(torch.empty(1).uniform_(0.94, 1.06).item())
        out = ((out - 0.5) * contrast + 0.5) * brightness
        out = out.clamp(0.0, 1.0)

    # Differentiable JPEG compression
    if torch.rand(1).item() < 0.75:
        q = int(torch.randint(65, 92, (1,)).item())
        out = diff_jpeg(out, quality=q)

    return out


# ---------------------------------------------------------------------------
# Vision Backbone Wrappers (Optimization Ensemble + Held-Out Evaluators)
# ---------------------------------------------------------------------------

class OpenClipWrapper(nn.Module):
    def __init__(self, model_name: str, pretrained: str, input_size: int, mean, std, device: torch.device):
        super().__init__()
        import open_clip

        self.name = f"{model_name}:{pretrained}"
        self.model, _, _ = open_clip.create_model_and_transforms(model_name, pretrained=pretrained)
        self.tokenizer = open_clip.get_tokenizer(model_name)
        self.model.eval().to(device)
        for p in self.model.parameters():
            p.requires_grad_(False)
        self.input_size = input_size
        self.register_buffer("mean", torch.tensor(mean, device=device).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor(std, device=device).view(1, 3, 1, 1))

    def encode_image(self, x: torch.Tensor) -> torch.Tensor:
        r = F.interpolate(x, size=(self.input_size, self.input_size), mode="bicubic", align_corners=False, antialias=True)
        normed = (r.clamp(0.0, 1.0) - self.mean) / self.std
        return F.normalize(self.model.encode_image(normed), dim=-1)

    @torch.no_grad()
    def encode_text(self, prompt: str, device: torch.device) -> torch.Tensor:
        tokens = self.tokenizer([prompt]).to(device)
        return F.normalize(self.model.encode_text(tokens), dim=-1)


class SDVaeWrapper(nn.Module):
    def __init__(self, repo_id: str, device: torch.device):
        super().__init__()
        from diffusers import AutoencoderKL

        self.name = f"VAE:{repo_id}"
        self.vae = AutoencoderKL.from_pretrained(repo_id).eval().to(device)
        for p in self.vae.parameters():
            p.requires_grad_(False)

    def encode_image(self, x: torch.Tensor) -> torch.Tensor:
        r = F.interpolate(x, size=(512, 512), mode="bilinear", align_corners=False)
        latents = self.vae.encode(r * 2.0 - 1.0).latent_dist.mean
        return F.normalize(latents.flatten(1), dim=-1)


class DinoV2Wrapper(nn.Module):
    def __init__(self, device: torch.device):
        super().__init__()
        self.name = "DINOv2:vits14"
        self.model = torch.hub.load("facebookresearch/dinov2", "dinov2_vits14").eval().to(device)
        for p in self.model.parameters():
            p.requires_grad_(False)
        self.register_buffer("mean", torch.tensor([0.485, 0.456, 0.406], device=device).view(1, 3, 1, 1))
        self.register_buffer("std", torch.tensor([0.229, 0.224, 0.225], device=device).view(1, 3, 1, 1))

    def encode_image(self, x: torch.Tensor) -> torch.Tensor:
        r = F.interpolate(x, size=(224, 224), mode="bicubic", align_corners=False, antialias=True)
        normed = (r.clamp(0.0, 1.0) - self.mean) / self.std
        return F.normalize(self.model(normed), dim=-1)


# ---------------------------------------------------------------------------
# Metrics & Real JPEG Q75 + 512x512 Verification
# ---------------------------------------------------------------------------

def psnr_db(orig: torch.Tensor, adv: torch.Tensor) -> float:
    mse = F.mse_loss(orig, adv).item()
    if mse < 1e-10:
        return 99.0
    return round(10.0 * math.log10(1.0 / mse), 2)


def jpeg_q75_and_resize_512(tensor: torch.Tensor, device: torch.device) -> torch.Tensor:
    pil = TF.to_pil_image(tensor.squeeze(0).cpu().clamp(0.0, 1.0))
    buf = io.BytesIO()
    pil.save(buf, format="JPEG", quality=75)
    buf.seek(0)
    reloaded = Image.open(buf).convert("RGB").resize((512, 512), Image.Resampling.BICUBIC)
    return TF.to_tensor(reloaded).unsqueeze(0).to(device)


@dataclass
class AttackConfig:
    algorithm: str = "di-fgsm"
    mode: str = "untargeted"
    target_prompt: str = "a plain blank concrete wall"
    epsilon: float = 12.0 / 255.0
    steps: int = 60
    eot_samples: int = 4
    momentum: float = 0.9
    lpips_weight: float = 0.45
    edge_mask: bool = True
    seed: int = 42


def run_poison_pipeline(
    input_path: Path,
    output_path: Path,
    cfg: AttackConfig,
) -> Dict:
    import lpips

    torch.manual_seed(cfg.seed)
    device = torch.device("cuda" if torch.cuda.is_available() else "cpu")

    pil_img = Image.open(input_path).convert("RGB")
    x_orig = TF.to_tensor(pil_img).unsqueeze(0).to(device)
    diff_jpeg = DiffJPEG(device)
    lpips_fn = lpips.LPIPS(net="alex").eval().to(device)
    saliency_mask = compute_saliency_mask(x_orig) if cfg.edge_mask else torch.ones_like(x_orig[:, :1])

    # Load optimization ensemble (CLIP ViT-L/14 + SigLIP + SD VAE)
    opt_models: List[nn.Module] = [
        OpenClipWrapper(
            "ViT-L-14",
            "openai",
            224,
            (0.48145466, 0.4578275, 0.40821073),
            (0.26862954, 0.26130258, 0.27577711),
            device,
        ),
        OpenClipWrapper(
            "ViT-B-16-SigLIP",
            "webli",
            224,
            (0.5, 0.5, 0.5),
            (0.5, 0.5, 0.5),
            device,
        ),
        SDVaeWrapper("stabilityai/sd-vae-ft-mse", device),
    ]

    with torch.no_grad():
        orig_embeds = [m.encode_image(x_orig) for m in opt_models]
        target_embeds: List[Optional[torch.Tensor]] = [
            m.encode_text(cfg.target_prompt, device) if (cfg.mode == "targeted" and hasattr(m, "encode_text")) else None
            for m in opt_models
        ]

    alpha = (cfg.epsilon * 1.5) / max(1, cfg.steps)
    delta = torch.zeros_like(x_orig)
    if cfg.algorithm == "pgd":
        delta = (torch.rand_like(x_orig) * 2.0 - 1.0) * cfg.epsilon * 0.25 * saliency_mask
    momentum_buf = torch.zeros_like(x_orig)

    for step in range(cfg.steps):
        grad_accum = torch.zeros_like(x_orig)
        for _ in range(cfg.eot_samples):
            d = delta.detach().requires_grad_(True)
            x_adv = (x_orig + d).clamp(0.0, 1.0)
            x_t = apply_eot(x_adv, diff_jpeg, diverse_resize=(cfg.algorithm == "di-fgsm"))

            loss = torch.tensor(0.0, device=device)
            for m, orig_e, tgt_e in zip(opt_models, orig_embeds, target_embeds):
                adv_e = m.encode_image(x_t)
                cos_orig = (adv_e * orig_e).sum(dim=-1).mean()
                if cfg.mode == "targeted" and tgt_e is not None:
                    cos_tgt = (adv_e * tgt_e).sum(dim=-1).mean()
                    loss = loss + (0.6 * cos_orig - cos_tgt)
                else:
                    loss = loss + cos_orig
            loss = loss / len(opt_models)

            if cfg.lpips_weight > 0:
                lp_loss = lpips_fn(x_adv * 2.0 - 1.0, x_orig * 2.0 - 1.0).mean()
                loss = loss + cfg.lpips_weight * lp_loss

            loss.backward()
            grad_accum += d.grad.detach() / cfg.eot_samples

        # Normalize gradient and update delta under L_inf * saliency_mask
        grad_norm = grad_accum / (grad_accum.abs().sum() + 1e-12)
        if cfg.algorithm == "pgd":
            delta = delta - alpha * grad_norm.sign() * saliency_mask
        else:
            momentum_buf = cfg.momentum * momentum_buf + grad_norm
            delta = delta - alpha * momentum_buf.sign() * saliency_mask

        bound = cfg.epsilon * saliency_mask
        delta = torch.max(torch.min(delta, bound), -bound)
        delta = (x_orig + delta).clamp(0.0, 1.0) - x_orig

        if (step + 1) % 10 == 0 or step == 0 or step + 1 == cfg.steps:
            print(f"[{step + 1:>3}/{cfg.steps}] avg_loss={loss.item():.4f} max_delta={delta.abs().max().item()*255:.2f}/255")

    x_final = (x_orig + delta).clamp(0.0, 1.0).detach()

    # Save lossless metadata-free PNG
    out_img = TF.to_pil_image(x_final.squeeze(0).cpu())
    out_img.save(output_path, format="PNG")

    # Held-out verification (NEVER seen during optimization)
    eval_models: List[nn.Module] = [
        OpenClipWrapper(
            "ViT-B-32",
            "laion2b_s34b_b79k",
            224,
            (0.48145466, 0.4578275, 0.40821073),
            (0.26862954, 0.26130258, 0.27577711),
            device,
        ),
        DinoV2Wrapper(device),
    ]

    x_jpeg512 = jpeg_q75_and_resize_512(x_final, device)
    held_out_report: List[Dict] = []

    with torch.no_grad():
        lpips_score = float(lpips_fn(x_final * 2.0 - 1.0, x_orig * 2.0 - 1.0).mean().item())
        for m in eval_models:
            e_orig = m.encode_image(x_orig)
            e_adv = m.encode_image(x_final)
            e_jpg = m.encode_image(x_jpeg512)
            cos_clean = float((e_orig * e_adv).sum(dim=-1).mean().item())
            cos_jpg = float((e_orig * e_jpg).sum(dim=-1).mean().item())
            held_out_report.append(
                {
                    "model": m.name,
                    "cosine_sim_clean": round(cos_clean, 4),
                    "cosine_drop_clean": round(1.0 - cos_clean, 4),
                    "cosine_sim_jpeg75_512": round(cos_jpg, 4),
                    "cosine_drop_jpeg75_512": round(1.0 - cos_jpg, 4),
                }
            )

    metrics = {
        "input": str(input_path),
        "output": str(output_path),
        "algorithm": cfg.algorithm,
        "mode": cfg.mode,
        "epsilon_255": round(cfg.epsilon * 255, 2),
        "max_linf_255": round(delta.abs().max().item() * 255, 2),
        "psnr_db": psnr_db(x_orig, x_final),
        "lpips": round(lpips_score, 4),
        "held_out_models": held_out_report,
    }
    print("\nVerification Report:")
    print(json.dumps(metrics, indent=2))
    return metrics


def main() -> None:
    parser = argparse.ArgumentParser(description="ArtForAll GPU Adversarial Feature-Space Poisoning")
    parser.add_argument("input", type=Path, help="Path to source image")
    parser.add_argument("output", type=Path, help="Path to output lossless PNG")
    parser.add_argument("--algorithm", choices=["mi-fgsm", "di-fgsm", "pgd"], default="di-fgsm")
    parser.add_argument("--mode", choices=["untargeted", "targeted"], default="untargeted")
    parser.add_argument("--target-prompt", type=str, default="a plain blank concrete wall")
    parser.add_argument("--epsilon", type=float, default=12.0, help="L_inf budget in pixel units [8..16]")
    parser.add_argument("--steps", type=int, default=60)
    parser.add_argument("--eot", type=int, default=4, help="EoT transform samples per step")
    parser.add_argument("--lpips-weight", type=float, default=0.45)
    parser.add_argument("--no-edge-mask", action="store_true")
    parser.add_argument("--seed", type=int, default=42)
    args = parser.parse_args()

    eps_clamped = max(1.0, min(32.0, args.epsilon)) / 255.0
    cfg = AttackConfig(
        algorithm=args.algorithm,
        mode=args.mode,
        target_prompt=args.target_prompt,
        epsilon=eps_clamped,
        steps=args.steps,
        eot_samples=args.eot,
        lpips_weight=args.lpips_weight,
        edge_mask=not args.no_edge_mask,
        seed=args.seed,
    )
    run_poison_pipeline(args.input, args.output, cfg)


if __name__ == "__main__":
    main()
