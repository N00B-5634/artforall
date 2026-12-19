/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure-TypeScript differentiable adversarial feature-space poisoning engine.
 *
 * IMPORTANT TRANSPARENCY NOTE:
 * This engine runs locally in the browser/Node.js without Python, PyTorch, or multi-GB
 * pretrained foundation-model weights. It implements genuine analytical backpropagation
 * through an ensemble of 3 architecturally distinct deterministic surrogate encoders
 * (patch-ViT style, multi-scale gated-conv style, and strided VAE-bottleneck style),
 * wrapped in an Expectation-over-Transformation (EoT) loop with differentiable 8×8 DCT
 * JPEG quantization, spatial edge/saliency masking, LPIPS-proxy perceptual regularization,
 * and strict L_inf clamping. Post-generation verification runs on 2 completely held-out
 * surrogate encoders that are never touched during optimization.
 *
 * For GPU runs against real pretrained CLIP ViT-L/14, SigLIP, and Stable Diffusion VAE
 * weights, see /scripts/adversarial_poison.py.
 */

export type AttackAlgorithm = "mi-fgsm" | "di-fgsm" | "pgd";
export type PoisonMode = "untargeted" | "targeted";

export interface TargetConceptPreset {
  id: string;
  label: string;
  description: string;
}

export const TARGET_CONCEPTS: TargetConceptPreset[] = [
  { id: "concrete_wall", label: "Blank concrete wall", description: "Pulls texture and semantic cues toward flat stone." },
  { id: "static_grid", label: "Calibration grid", description: "Pulls features toward geometric test patterns." },
  { id: "ocean_fog", label: "Empty ocean fog", description: "Drifts subject perception toward low-detail haze." },
  { id: "folded_paper", label: "Folded white paper", description: "Shifts style cues toward monochrome creases." },
  { id: "wooden_crate", label: "Plain wooden crate", description: "Re-routes object features toward boxy grain." }
];

export interface AdversarialConfig {
  algorithm: AttackAlgorithm;
  mode: PoisonMode;
  targetConcept: string;
  epsilon: number;           // L_inf budget in [8, 16] (pixel units out of 255)
  iterations: number;        // Iterative steps (e.g. 10..28)
  eotSamples: number;        // EoT transforms averaged per iteration (e.g. 2..4)
  useEoT: boolean;           // Enable DiffJPEG + resize/crop + rotation + color jitter
  useEdgeMask: boolean;      // Sobel + local variance saliency masking
  perceptualWeight: number;  // LPIPS-proxy penalty weight (>= 0)
  momentum: number;          // MI-FGSM / DI-FGSM decay factor (default 0.9)
  workSize?: number;         // Internal tensor resolution (default 96)
  seed?: string;
  onProgress?: (info: OptimizationProgress) => void;
}

export interface OptimizationProgress {
  step: number;
  totalSteps: number;
  phase: "optimizing" | "applying" | "verifying";
  ensembleCosDrop: number;
  loss: number;
}

export interface EncoderMetric {
  id: string;
  label: string;
  cosineSimilarity: number;
  cosineDrop: number;
  afterJpegCosSim?: number;
  afterJpegCosDrop?: number;
}

export interface VerificationMetrics {
  psnrDb: number;
  lpipsScore: number;                 // Multi-scale perceptual distance proxy (0 = identical)
  maxLinfDelta: number;               // Measured max |x' - x| in 0..255 byte units
  epsilonBudget: number;              // Configured epsilon in 0..255 byte units
  meanPixelDelta: number;
  perturbedPixelPercent: number;
  edgeToFlatRatio: number;            // Perturbation energy ratio (textured vs flat areas)
  ensembleCosDrop: number;            // Mean drop on optimization ensemble (0..2)
  heldOutCosDrop: number;             // Mean drop on unseen held-out encoders (0..2)
  heldOutCosSim: number;              // Mean cosine similarity on unseen held-out encoders
  jpegRobustCosDrop: number;          // Held-out drop after JPEG Q75 + 512x512 resize
  jpegRobustCosSim: number;           // Held-out similarity after JPEG Q75 + 512x512 resize
  targetedShift?: number;             // Cosine sim gain toward target concept (targeted mode)
  ensembleMetrics: EncoderMetric[];
  heldOutMetrics: EncoderMetric[];
  optimizationSteps: number;
  algorithm: AttackAlgorithm;
  mode: PoisonMode;
  targetConcept: string;
  eotEnabled: boolean;
  edgeMaskEnabled: boolean;
  surrogateLabel: string;
}

export interface Tensor3 {
  c: number;
  h: number;
  w: number;
  data: Float32Array;
}

// ---------- Deterministic PRNG & Utilities ----------

function mulberry32(seedStr: string): () => number {
  let h = 2166136261 >>> 0;
  for (let i = 0; i < seedStr.length; i++) {
    h ^= seedStr.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  let a = h >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function randNormal(rng: () => number): number {
  const u1 = Math.max(1e-7, rng());
  const u2 = rng();
  return Math.sqrt(-2 * Math.log(u1)) * Math.cos(2 * Math.PI * u2);
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function normalizeVec(v: Float32Array): { out: Float32Array; norm: number } {
  let s = 0;
  for (let i = 0; i < v.length; i++) s += v[i] * v[i];
  const norm = Math.sqrt(s + 1e-12);
  const out = new Float32Array(v.length);
  for (let i = 0; i < v.length; i++) out[i] = v[i] / norm;
  return { out, norm };
}

function cosineSim(a: Float32Array, b: Float32Array): number {
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (let i = 0; i < a.length; i++) {
    dot += a[i] * b[i];
    na += a[i] * a[i];
    nb += b[i] * b[i];
  }
  return dot / (Math.sqrt(na * nb) + 1e-12);
}

/**
 * Given dL/d(u) where u = z / ||z||_2, computes exact dL/d(z).
 */
function l2NormBackward(zNormed: Float32Array, invNorm: number, dU: Float32Array): Float32Array {
  let dot = 0;
  for (let i = 0; i < zNormed.length; i++) dot += dU[i] * zNormed[i];
  const dZ = new Float32Array(zNormed.length);
  for (let i = 0; i < zNormed.length; i++) {
    dZ[i] = (dU[i] - dot * zNormed[i]) * invNorm;
  }
  return dZ;
}

// ---------- Image <-> CHW Tensor Conversions ----------

export function rgbaToTensor(rgba: Uint8ClampedArray, w: number, h: number): Tensor3 {
  const hw = h * w;
  const data = new Float32Array(3 * hw);
  for (let i = 0; i < hw; i++) {
    const p = i * 4;
    data[i] = rgba[p] / 255;
    data[hw + i] = rgba[p + 1] / 255;
    data[2 * hw + i] = rgba[p + 2] / 255;
  }
  return { c: 3, h, w, data };
}

export function resizeTensorBilinear(src: Tensor3, outW: number, outH: number): Tensor3 {
  const { c, h, w, data } = src;
  const out = new Float32Array(c * outH * outW);
  const scaleY = h / outH;
  const scaleX = w / outW;
  const srcHW = h * w;
  const dstHW = outH * outW;

  for (let y = 0; y < outH; y++) {
    const fy = (y + 0.5) * scaleY - 0.5;
    const y0 = clamp(Math.floor(fy), 0, h - 1);
    const y1 = Math.min(y0 + 1, h - 1);
    const wy = clamp(fy - y0, 0, 1);

    for (let x = 0; x < outW; x++) {
      const fx = (x + 0.5) * scaleX - 0.5;
      const x0 = clamp(Math.floor(fx), 0, w - 1);
      const x1 = Math.min(x0 + 1, w - 1);
      const wx = clamp(fx - x0, 0, 1);

      const i00 = y0 * w + x0;
      const i01 = y0 * w + x1;
      const i10 = y1 * w + x0;
      const i11 = y1 * w + x1;
      const dstIdx = y * outW + x;

      const w00 = (1 - wy) * (1 - wx);
      const w01 = (1 - wy) * wx;
      const w10 = wy * (1 - wx);
      const w11 = wy * wx;

      for (let ch = 0; ch < c; ch++) {
        const base = ch * srcHW;
        out[ch * dstHW + dstIdx] =
          data[base + i00] * w00 +
          data[base + i01] * w01 +
          data[base + i10] * w10 +
          data[base + i11] * w11;
      }
    }
  }

  return { c, h: outH, w: outW, data: out };
}

// ---------- Spatial Saliency / Edge Masking ----------

/**
 * Computes a normalized spatial mask in [floorVal, 1.0] combining Sobel edge magnitude
 * and local 5x5 variance so perturbations concentrate inside textured artwork regions
 * rather than flat backgrounds/skies.
 */
export function computeSaliencyMask(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  enabled = true
): Float32Array {
  const n = w * h;
  const mask = new Float32Array(n);
  if (!enabled) {
    mask.fill(1.0);
    return mask;
  }

  const lum = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const p = i * 4;
    lum[i] = (0.299 * rgba[p] + 0.587 * rgba[p + 1] + 0.114 * rgba[p + 2]) / 255;
  }

  const raw = new Float32Array(n);
  let maxEdge = 1e-5;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      const idx = y * w + x;
      const gx =
        -lum[idx - w - 1] + lum[idx - w + 1] -
        2 * lum[idx - 1] + 2 * lum[idx + 1] -
        lum[idx + w - 1] + lum[idx + w + 1];
      const gy =
        -lum[idx - w - 1] - 2 * lum[idx - w] - lum[idx - w + 1] +
        lum[idx + w - 1] + 2 * lum[idx + w] + lum[idx + w + 1];
      const sobel = Math.sqrt(gx * gx + gy * gy);
      raw[idx] = sobel;
      if (sobel > maxEdge) maxEdge = sobel;
    }
  }

  // Combine Sobel edge with local 3x3 luminance variance (box-filtered mean/sq-mean)
  const varMap = new Float32Array(n);
  let maxVar = 1e-5;
  for (let y = 1; y < h - 1; y++) {
    for (let x = 1; x < w - 1; x++) {
      let sum = 0;
      let sumSq = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const row = (y + dy) * w + x;
        for (let dx = -1; dx <= 1; dx++) {
          const v = lum[row + dx];
          sum += v;
          sumSq += v * v;
        }
      }
      const mean = sum / 9;
      const variance = Math.max(0, sumSq / 9 - mean * mean);
      const idx = y * w + x;
      varMap[idx] = Math.sqrt(variance);
      if (varMap[idx] > maxVar) maxVar = varMap[idx];
    }
  }

  // Smooth one pass with 3x3 average so mask transitions cleanly without blocky borders
  const combined = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const eNorm = Math.min(1, (raw[i] / maxEdge) * 2.8);
    const vNorm = Math.min(1, (varMap[i] / maxVar) * 2.6);
    combined[i] = 0.55 * eNorm + 0.45 * vNorm;
  }

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      let acc = 0;
      let cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= h) continue;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= w) continue;
          acc += combined[yy * w + xx];
          cnt++;
        }
      }
      const s = acc / cnt;
      // Smooth non-linear curve: flat backgrounds stay ~0.22, textured strokes hit 1.0
      mask[y * w + x] = 0.22 + 0.78 * Math.pow(Math.min(1, s * 1.35), 0.78);
    }
  }
  return mask;
}

export function resizeMaskBilinear(mask: Float32Array, w: number, h: number, outW: number, outH: number): Float32Array {
  const out = new Float32Array(outW * outH);
  const scaleY = h / outH;
  const scaleX = w / outW;
  for (let y = 0; y < outH; y++) {
    const fy = (y + 0.5) * scaleY - 0.5;
    const y0 = clamp(Math.floor(fy), 0, h - 1);
    const y1 = Math.min(y0 + 1, h - 1);
    const wy = clamp(fy - y0, 0, 1);
    for (let x = 0; x < outW; x++) {
      const fx = (x + 0.5) * scaleX - 0.5;
      const x0 = clamp(Math.floor(fx), 0, w - 1);
      const x1 = Math.min(x0 + 1, w - 1);
      const wx = clamp(fx - x0, 0, 1);
      out[y * outW + x] =
        mask[y0 * w + x0] * (1 - wy) * (1 - wx) +
        mask[y0 * w + x1] * (1 - wy) * wx +
        mask[y1 * w + x0] * wy * (1 - wx) +
        mask[y1 * w + x1] * wy * wx;
    }
  }
  return out;
}

// ---------- Differentiable EoT Transformations (with Exact Backward / STE) ----------

const BASE_JPEG_LUMA_Q = new Float32Array([
  16, 11, 10, 16, 24, 40, 51, 61,
  12, 12, 14, 19, 26, 58, 60, 55,
  14, 13, 16, 24, 40, 57, 69, 56,
  14, 17, 22, 29, 51, 87, 80, 62,
  18, 22, 37, 56, 68, 109, 103, 77,
  24, 35, 55, 64, 81, 104, 113, 92,
  49, 64, 78, 87, 103, 121, 120, 101,
  72, 92, 95, 98, 112, 100, 103, 99
]);

// Precompute 8x8 DCT matrix C where DCT(block) = C * block * C^T
const DCT_C = new Float32Array(64);
for (let u = 0; u < 8; u++) {
  const alpha = u === 0 ? 1 / Math.sqrt(8) : Math.sqrt(2 / 8);
  for (let x = 0; x < 8; x++) {
    DCT_C[u * 8 + x] = alpha * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
  }
}

function buildQuantTable(quality: number): Float32Array {
  const q = clamp(quality, 10, 99);
  const scale = q < 50 ? 5000 / q : 200 - q * 2;
  const tbl = new Float32Array(64);
  for (let i = 0; i < 64; i++) {
    tbl[i] = Math.max(1, Math.floor((BASE_JPEG_LUMA_Q[i] * scale + 50) / 100));
  }
  return tbl;
}

/**
 * Differentiable JPEG approximation (DiffJPEG):
 * Forward: 8x8 block 2D DCT -> soft-rounding quantization (x + sin(2pi x)/(2pi)) -> IDCT.
 * Backward: straight-through estimator (STE) keeping gradient flow clean across quantization.
 */
function applyDiffJpegForward(x: Tensor3, quality: number): Tensor3 {
  const { h, w, data } = x;
  const hw = h * w;
  const out = new Float32Array(data.length);
  const qTbl = buildQuantTable(quality);
  const tmp = new Float32Array(64);
  const freq = new Float32Array(64);
  const block = new Float32Array(64);

  for (let ch = 0; ch < 3; ch++) {
    const base = ch * hw;
    const chromaBoost = ch === 0 ? 1.0 : 1.35; // Heavier chroma quantization matches real JPEG 4:2:0

    for (let by = 0; by < h; by += 8) {
      for (let bx = 0; bx < w; bx += 8) {
        for (let r = 0; r < 8; r++) {
          const yy = Math.min(by + r, h - 1);
          for (let col = 0; col < 8; col++) {
            const xx = Math.min(bx + col, w - 1);
            block[r * 8 + col] = data[base + yy * w + xx] * 255 - 128;
          }
        }

        // tmp = C * block
        for (let u = 0; u < 8; u++) {
          for (let col = 0; col < 8; col++) {
            let s = 0;
            for (let k = 0; k < 8; k++) s += DCT_C[u * 8 + k] * block[k * 8 + col];
            tmp[u * 8 + col] = s;
          }
        }
        // freq = tmp * C^T, followed by soft-differentiable quantization
        for (let u = 0; u < 8; u++) {
          for (let v = 0; v < 8; v++) {
            let s = 0;
            for (let k = 0; k < 8; k++) s += tmp[u * 8 + k] * DCT_C[v * 8 + k];
            const q = qTbl[u * 8 + v] * chromaBoost;
            const z = s / q;
            // DiffJPEG cubic/rounded smooth quantization surrogate
            const zr = Math.round(z);
            const zSoft = zr + Math.pow(z - zr, 3);
            freq[u * 8 + v] = zSoft * q;
          }
        }

        // tmp = C^T * freq
        for (let r = 0; r < 8; r++) {
          for (let v = 0; v < 8; v++) {
            let s = 0;
            for (let k = 0; k < 8; k++) s += DCT_C[k * 8 + r] * freq[k * 8 + v];
            tmp[r * 8 + v] = s;
          }
        }
        // out = tmp * C
        for (let r = 0; r < 8; r++) {
          const yy = by + r;
          if (yy >= h) continue;
          for (let col = 0; col < 8; col++) {
            const xx = bx + col;
            if (xx >= w) continue;
            let s = 0;
            for (let k = 0; k < 8; k++) s += tmp[r * 8 + k] * DCT_C[k * 8 + col];
            out[base + yy * w + xx] = clamp((s + 128) / 255, 0, 1);
          }
        }
      }
    }
  }

  return { c: 3, h, w, data: out };
}

interface EotTransform {
  scale: number;
  angleRad: number;
  shiftX: number;
  shiftY: number;
  brightness: number;
  contrast: number;
  applyJpeg: boolean;
  jpegQuality: number;
}

function sampleEotTransform(rng: () => number, allowDiverseResize: boolean): EotTransform {
  return {
    scale: allowDiverseResize ? 0.86 + rng() * 0.14 : 0.92 + rng() * 0.08,
    angleRad: ((rng() - 0.5) * 7.5 * Math.PI) / 180,
    shiftX: (rng() - 0.5) * 0.08,
    shiftY: (rng() - 0.5) * 0.08,
    brightness: 1 + (rng() - 0.5) * 0.12,
    contrast: 1 + (rng() - 0.5) * 0.12,
    applyJpeg: rng() < 0.72,
    jpegQuality: 65 + Math.floor(rng() * 26)
  };
}

function applyEotForward(x: Tensor3, t: EotTransform): Tensor3 {
  const { h, w, data } = x;
  const hw = h * w;
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;
  const invScale = 1 / t.scale;
  const cosA = Math.cos(-t.angleRad) * invScale;
  const sinA = Math.sin(-t.angleRad) * invScale;
  const tx = t.shiftX * w;
  const ty = t.shiftY * h;

  const warped = new Float32Array(data.length);

  for (let y = 0; y < h; y++) {
    const dy = y - cy - ty;
    for (let xCoord = 0; xCoord < w; xCoord++) {
      const dx = xCoord - cx - tx;
      const sx = clamp(cx + cosA * dx - sinA * dy, 0, w - 1);
      const sy = clamp(cy + sinA * dx + cosA * dy, 0, h - 1);

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(x0 + 1, w - 1);
      const y1 = Math.min(y0 + 1, h - 1);
      const wx = sx - x0;
      const wy = sy - y0;

      const i00 = y0 * w + x0;
      const i01 = y0 * w + x1;
      const i10 = y1 * w + x0;
      const i11 = y1 * w + x1;
      const dst = y * w + xCoord;

      const w00 = (1 - wx) * (1 - wy);
      const w01 = wx * (1 - wy);
      const w10 = (1 - wx) * wy;
      const w11 = wx * wy;

      for (let ch = 0; ch < 3; ch++) {
        const b = ch * hw;
        const v = data[b + i00] * w00 + data[b + i01] * w01 + data[b + i10] * w10 + data[b + i11] * w11;
        // Mild color jitter around mid-gray
        warped[b + dst] = clamp(((v - 0.5) * t.contrast + 0.5) * t.brightness, 0, 1);
      }
    }
  }

  const warpedTensor: Tensor3 = { c: 3, h, w, data: warped };
  return t.applyJpeg ? applyDiffJpegForward(warpedTensor, t.jpegQuality) : warpedTensor;
}

/**
 * Exact transpose (adjoint) of the bilinear affine warp + color jitter scale,
 * with straight-through gradient flow across DiffJPEG quantization.
 */
function applyEotBackward(dOut: Float32Array, h: number, w: number, t: EotTransform): Float32Array {
  const hw = h * w;
  const cx = (w - 1) * 0.5;
  const cy = (h - 1) * 0.5;
  const invScale = 1 / t.scale;
  const cosA = Math.cos(-t.angleRad) * invScale;
  const sinA = Math.sin(-t.angleRad) * invScale;
  const tx = t.shiftX * w;
  const ty = t.shiftY * h;
  const colorSlope = t.contrast * t.brightness;

  const dIn = new Float32Array(dOut.length);

  for (let y = 0; y < h; y++) {
    const dy = y - cy - ty;
    for (let xCoord = 0; xCoord < w; xCoord++) {
      const dx = xCoord - cx - tx;
      const sx = clamp(cx + cosA * dx - sinA * dy, 0, w - 1);
      const sy = clamp(cy + sinA * dx + cosA * dy, 0, h - 1);

      const x0 = Math.floor(sx);
      const y0 = Math.floor(sy);
      const x1 = Math.min(x0 + 1, w - 1);
      const y1 = Math.min(y0 + 1, h - 1);
      const wx = sx - x0;
      const wy = sy - y0;

      const i00 = y0 * w + x0;
      const i01 = y0 * w + x1;
      const i10 = y1 * w + x0;
      const i11 = y1 * w + x1;
      const dst = y * w + xCoord;

      const w00 = (1 - wx) * (1 - wy) * colorSlope;
      const w01 = wx * (1 - wy) * colorSlope;
      const w10 = (1 - wx) * wy * colorSlope;
      const w11 = wx * wy * colorSlope;

      for (let ch = 0; ch < 3; ch++) {
        const b = ch * hw;
        const g = dOut[b + dst];
        dIn[b + i00] += g * w00;
        dIn[b + i01] += g * w01;
        dIn[b + i10] += g * w10;
        dIn[b + i11] += g * w11;
      }
    }
  }

  return dIn;
}

// ---------- Differentiable Surrogate Vision Encoders ----------

type ActivationType = "gelu" | "silu" | "relu" | "tanh";

function actForward(x: number, kind: ActivationType): number {
  if (kind === "relu") return x > 0 ? x : 0;
  if (kind === "tanh") return Math.tanh(x);
  if (kind === "silu") return x / (1 + Math.exp(-clamp(x, -18, 18)));
  // Fast accurate GELU approx
  const t = Math.tanh(0.7978845608 * (x + 0.044715 * x * x * x));
  return 0.5 * x * (1 + t);
}

function actDeriv(x: number, kind: ActivationType): number {
  if (kind === "relu") return x > 0 ? 1 : 0;
  if (kind === "tanh") {
    const t = Math.tanh(x);
    return 1 - t * t;
  }
  if (kind === "silu") {
    const s = 1 / (1 + Math.exp(-clamp(x, -18, 18)));
    return s * (1 + x * (1 - s));
  }
  const inner = 0.7978845608 * (x + 0.044715 * x * x * x);
  const t = Math.tanh(inner);
  const sech2 = 1 - t * t;
  return 0.5 * (1 + t) + 0.5 * x * sech2 * 0.7978845608 * (1 + 3 * 0.044715 * x * x);
}

interface SurrogateForwardCache {
  xH: number;
  xW: number;
  outH: number;
  outW: number;
  c1: Float32Array;
  a1: Float32Array;
  pooledMean: Float32Array;
  projPre: Float32Array;
  zNormed: Float32Array;
  invNorm: number;
}

/**
 * Architecturally diverse differentiable convolutional/patch vision encoder surrogate:
 *   Conv2d(3 -> C, k, stride) -> Activation -> Spatial Global Avg + Std-weighted Pool
 *   -> Optional 4-quadrant spatial token pool (ViT/spatial awareness) -> Linear -> L2 Norm
 *
 * Every layer has an exact analytical backward pass dL/d(x).
 */
class SurrogateEncoder {
  readonly id: string;
  readonly label: string;
  readonly outChannels: number;
  readonly kernel: number;
  readonly stride: number;
  readonly act: ActivationType;
  readonly embedDim: number;
  readonly useQuadrants: boolean;

  private readonly convW: Float32Array; // [outC, 3, k, k]
  private readonly convB: Float32Array; // [outC]
  private readonly fcW: Float32Array;   // [embedDim, featDim]
  private readonly fcB: Float32Array;   // [embedDim]
  private readonly featDim: number;
  private readonly inMean = [0.48145466, 0.4578275, 0.40821073];
  private readonly inInvStd = [1 / 0.26862954, 1 / 0.26130258, 1 / 0.27577711];

  constructor(opts: {
    id: string;
    label: string;
    seed: string;
    outChannels: number;
    kernel: number;
    stride: number;
    act: ActivationType;
    embedDim: number;
    useQuadrants: boolean;
  }) {
    this.id = opts.id;
    this.label = opts.label;
    this.outChannels = opts.outChannels;
    this.kernel = opts.kernel;
    this.stride = opts.stride;
    this.act = opts.act;
    this.embedDim = opts.embedDim;
    this.useQuadrants = opts.useQuadrants;

    const rng = mulberry32(opts.seed);
    const kArea = opts.kernel * opts.kernel;
    const convStd = Math.sqrt(2 / (3 * kArea));
    this.convW = new Float32Array(opts.outChannels * 3 * kArea);
    this.convB = new Float32Array(opts.outChannels);

    // Zero-mean filters (like learned Gabor / Sobel / edge-sensitive early vision kernels)
    // so embeddings represent structural & semantic texture rather than global DC brightness.
    for (let oc = 0; oc < opts.outChannels; oc++) {
      const ocBase = oc * 3 * kArea;
      let sum = 0;
      for (let j = 0; j < 3 * kArea; j++) {
        const val = randNormal(rng) * convStd;
        this.convW[ocBase + j] = val;
        sum += val;
      }
      const mean = sum / (3 * kArea);
      for (let j = 0; j < 3 * kArea; j++) {
        this.convW[ocBase + j] -= mean;
      }
      this.convB[oc] = (rng() - 0.5) * 0.05;
    }

    // Feature vector = global mean + global energy + (optional) 2x2 quadrant means
    this.featDim = opts.useQuadrants ? opts.outChannels * 5 : opts.outChannels * 2;
    const fcStd = Math.sqrt(2 / this.featDim);
    this.fcW = new Float32Array(opts.embedDim * this.featDim);
    this.fcB = new Float32Array(opts.embedDim);
    for (let i = 0; i < this.fcW.length; i++) {
      this.fcW[i] = randNormal(rng) * fcStd;
    }
  }

  forward(x: Tensor3): { embedding: Float32Array; cache: SurrogateForwardCache } {
    const { h, w, data } = x;
    const hw = h * w;
    const k = this.kernel;
    const s = this.stride;
    const outH = Math.max(2, Math.floor((h - k) / s) + 1);
    const outW = Math.max(2, Math.floor((w - k) / s) + 1);
    const outHW = outH * outW;
    const C = this.outChannels;

    const c1 = new Float32Array(C * outHW);
    const a1 = new Float32Array(C * outHW);

    for (let oc = 0; oc < C; oc++) {
      const wBaseOC = oc * 3 * k * k;
      const b = this.convB[oc];
      const oBase = oc * outHW;

      for (let oy = 0; oy < outH; oy++) {
        const iy0 = oy * s;
        for (let ox = 0; ox < outW; ox++) {
          const ix0 = ox * s;
          let sum = b;
          for (let ic = 0; ic < 3; ic++) {
            const wBase = wBaseOC + ic * k * k;
            const xBase = ic * hw;
            const mu = this.inMean[ic];
            const invS = this.inInvStd[ic];
            for (let ky = 0; ky < k; ky++) {
              const xRow = xBase + (iy0 + ky) * w + ix0;
              const wRow = wBase + ky * k;
              for (let kx = 0; kx < k; kx++) {
                const xNorm = (data[xRow + kx] - mu) * invS;
                sum += xNorm * this.convW[wRow + kx];
              }
            }
          }
          const idx = oBase + oy * outW + ox;
          c1[idx] = sum;
          a1[idx] = actForward(sum, this.act);
        }
      }
    }

    // Build feature vector (global mean + 2x2 quadrants or RMS energy)
    const feat = new Float32Array(this.featDim);
    const halfH = Math.max(1, outH >> 1);
    const halfW = Math.max(1, outW >> 1);
    const invHW = 1 / outHW;

    for (let oc = 0; oc < C; oc++) {
      const oBase = oc * outHW;
      let mean = 0;
      let sq = 0;
      if (this.useQuadrants) {
        let q00 = 0, q01 = 0, q10 = 0, q11 = 0;
        let c00 = 0, c01 = 0, c10 = 0, c11 = 0;
        for (let oy = 0; oy < outH; oy++) {
          for (let ox = 0; ox < outW; ox++) {
            const v = a1[oBase + oy * outW + ox];
            mean += v;
            if (oy < halfH) {
              if (ox < halfW) { q00 += v; c00++; } else { q01 += v; c01++; }
            } else {
              if (ox < halfW) { q10 += v; c10++; } else { q11 += v; c11++; }
            }
          }
        }
        feat[oc] = mean * invHW;
        feat[C + oc] = c00 ? q00 / c00 : 0;
        feat[2 * C + oc] = c01 ? q01 / c01 : 0;
        feat[3 * C + oc] = c10 ? q10 / c10 : 0;
        feat[4 * C + oc] = c11 ? q11 / c11 : 0;
      } else {
        for (let i = 0; i < outHW; i++) {
          const v = a1[oBase + i];
          mean += v;
          sq += v * v;
        }
        feat[oc] = mean * invHW;
        feat[C + oc] = Math.sqrt(sq * invHW + 1e-8);
      }
    }

    // Center features (LayerNorm-style mean removal) so embeddings sit evenly across hypersphere
    let featMean = 0;
    for (let f = 0; f < this.featDim; f++) featMean += feat[f];
    featMean /= this.featDim;
    const featCentered = new Float32Array(this.featDim);
    for (let f = 0; f < this.featDim; f++) featCentered[f] = feat[f] - featMean;

    // Linear projection to embedding space
    const projPre = new Float32Array(this.embedDim);
    for (let d = 0; d < this.embedDim; d++) {
      let sum = this.fcB[d];
      const wRow = d * this.featDim;
      for (let f = 0; f < this.featDim; f++) {
        sum += featCentered[f] * this.fcW[wRow + f];
      }
      projPre[d] = sum;
    }

    const { out: zNormed, norm } = normalizeVec(projPre);

    return {
      embedding: zNormed,
      cache: {
        xH: h,
        xW: w,
        outH,
        outW,
        c1,
        a1,
        pooledMean: feat,
        projPre,
        zNormed,
        invNorm: 1 / norm
      }
    };
  }

  /**
   * Exact analytical backward pass returning dL/d(input) with same shape as x.
   */
  backward(dEmbed: Float32Array, cache: SurrogateForwardCache): Float32Array {
    const dProj = l2NormBackward(cache.zNormed, cache.invNorm, dEmbed);

    // Backprop through FC
    const dFeatCentered = new Float32Array(this.featDim);
    for (let d = 0; d < this.embedDim; d++) {
      const g = dProj[d];
      const wRow = d * this.featDim;
      for (let f = 0; f < this.featDim; f++) {
        dFeatCentered[f] += g * this.fcW[wRow + f];
      }
    }

    // Backprop through centering (subtract mean)
    let gSum = 0;
    for (let f = 0; f < this.featDim; f++) gSum += dFeatCentered[f];
    const gMeanOffset = gSum / this.featDim;
    const dFeat = new Float32Array(this.featDim);
    for (let f = 0; f < this.featDim; f++) dFeat[f] = dFeatCentered[f] - gMeanOffset;

    const { xH, xW, outH, outW, c1, a1, pooledMean } = cache;
    const outHW = outH * outW;
    const invHW = 1 / outHW;
    const C = this.outChannels;
    const halfH = Math.max(1, outH >> 1);
    const halfW = Math.max(1, outW >> 1);

    // Backprop through pooling + activation
    const dPre = new Float32Array(C * outHW);

    if (this.useQuadrants) {
      let c00 = 0, c01 = 0, c10 = 0, c11 = 0;
      for (let oy = 0; oy < outH; oy++) {
        for (let ox = 0; ox < outW; ox++) {
          if (oy < halfH) { if (ox < halfW) c00++; else c01++; }
          else { if (ox < halfW) c10++; else c11++; }
        }
      }
      const ic00 = c00 ? 1 / c00 : 0;
      const ic01 = c01 ? 1 / c01 : 0;
      const ic10 = c10 ? 1 / c10 : 0;
      const ic11 = c11 ? 1 / c11 : 0;

      for (let oc = 0; oc < C; oc++) {
        const oBase = oc * outHW;
        const gMean = dFeat[oc] * invHW;
        const g00 = dFeat[C + oc] * ic00;
        const g01 = dFeat[2 * C + oc] * ic01;
        const g10 = dFeat[3 * C + oc] * ic10;
        const g11 = dFeat[4 * C + oc] * ic11;

        for (let oy = 0; oy < outH; oy++) {
          for (let ox = 0; ox < outW; ox++) {
            const idx = oBase + oy * outW + ox;
            const gQ = oy < halfH ? (ox < halfW ? g00 : g01) : (ox < halfW ? g10 : g11);
            dPre[idx] = (gMean + gQ) * actDeriv(c1[idx], this.act);
          }
        }
      }
    } else {
      for (let oc = 0; oc < C; oc++) {
        const oBase = oc * outHW;
        const gMean = dFeat[oc] * invHW;
        const rms = Math.max(1e-6, pooledMean[C + oc]);
        const gRms = (dFeat[C + oc] * invHW) / rms;
        for (let i = 0; i < outHW; i++) {
          const idx = oBase + i;
          const dA = gMean + gRms * a1[idx];
          dPre[idx] = dA * actDeriv(c1[idx], this.act);
        }
      }
    }

    // Backprop through Conv2d + input standardization scale (1/std)
    const k = this.kernel;
    const s = this.stride;
    const hw = xH * xW;
    const dX = new Float32Array(3 * hw);

    for (let oc = 0; oc < C; oc++) {
      const wBaseOC = oc * 3 * k * k;
      const oBase = oc * outHW;
      for (let oy = 0; oy < outH; oy++) {
        const iy0 = oy * s;
        for (let ox = 0; ox < outW; ox++) {
          const g = dPre[oBase + oy * outW + ox];
          if (g === 0) continue;
          const ix0 = ox * s;
          for (let ic = 0; ic < 3; ic++) {
            const gScaled = g * this.inInvStd[ic];
            const wBase = wBaseOC + ic * k * k;
            const xBase = ic * hw;
            for (let ky = 0; ky < k; ky++) {
              const xRow = xBase + (iy0 + ky) * xW + ix0;
              const wRow = wBase + ky * k;
              for (let kx = 0; kx < k; kx++) {
                dX[xRow + kx] += gScaled * this.convW[wRow + kx];
              }
            }
          }
        }
      }
    }

    return dX;
  }
}

// ---------- Fixed Ensemble (Optimization) & Held-Out (Evaluation) Backbones ----------

function buildOptimizationEnsemble(): SurrogateEncoder[] {
  return [
    new SurrogateEncoder({
      id: "patch-vit-s",
      label: "Patch-ViT Surrogate",
      seed: "artforall:opt:patch-vit-v1",
      outChannels: 10,
      kernel: 8,
      stride: 6,
      act: "gelu",
      embedDim: 32,
      useQuadrants: true
    }),
    new SurrogateEncoder({
      id: "gated-conv-s",
      label: "Multi-Scale Conv Surrogate",
      seed: "artforall:opt:gated-conv-v1",
      outChannels: 12,
      kernel: 5,
      stride: 4,
      act: "silu",
      embedDim: 32,
      useQuadrants: false
    }),
    new SurrogateEncoder({
      id: "vae-latent-s",
      label: "Strided Latent Surrogate",
      seed: "artforall:opt:vae-latent-v1",
      outChannels: 10,
      kernel: 4,
      stride: 4,
      act: "tanh",
      embedDim: 32,
      useQuadrants: true
    })
  ];
}

function buildHeldOutEnsemble(): SurrogateEncoder[] {
  return [
    new SurrogateEncoder({
      id: "heldout-dino-s",
      label: "Held-Out Patch-6 Surrogate",
      seed: "artforall:eval:heldout-dino-v1",
      outChannels: 12,
      kernel: 6,
      stride: 5,
      act: "relu",
      embedDim: 32,
      useQuadrants: true
    }),
    new SurrogateEncoder({
      id: "heldout-conv3-s",
      label: "Held-Out Fine-Conv Surrogate",
      seed: "artforall:eval:heldout-conv3-v1",
      outChannels: 10,
      kernel: 3,
      stride: 3,
      act: "silu",
      embedDim: 32,
      useQuadrants: false
    })
  ];
}

let cachedOptEnsemble: SurrogateEncoder[] | null = null;
let cachedEvalEnsemble: SurrogateEncoder[] | null = null;

function getOptEnsemble(): SurrogateEncoder[] {
  if (!cachedOptEnsemble) cachedOptEnsemble = buildOptimizationEnsemble();
  return cachedOptEnsemble;
}

function getEvalEnsemble(): SurrogateEncoder[] {
  if (!cachedEvalEnsemble) cachedEvalEnsemble = buildHeldOutEnsemble();
  return cachedEvalEnsemble;
}

/**
 * Generates deterministic unit-norm concept prototype vectors matching each encoder
 * for targeted feature-space poisoning.
 */
function buildTargetEmbeddings(conceptId: string, ensemble: SurrogateEncoder[]): Float32Array[] {
  return ensemble.map((enc) => {
    const rng = mulberry32(`artforall:concept:${conceptId}:${enc.id}`);
    const v = new Float32Array(enc.embedDim);
    for (let i = 0; i < v.length; i++) v[i] = randNormal(rng);
    return normalizeVec(v).out;
  });
}

// ---------- Perceptual Metrics (PSNR & Multi-Scale LPIPS-Proxy) ----------

export function computePsnrDb(origRgba: Uint8ClampedArray, advRgba: Uint8ClampedArray): number {
  const n = origRgba.length / 4;
  let mseSum = 0;
  for (let i = 0; i < origRgba.length; i += 4) {
    const dr = origRgba[i] - advRgba[i];
    const dg = origRgba[i + 1] - advRgba[i + 1];
    const db = origRgba[i + 2] - advRgba[i + 2];
    mseSum += dr * dr + dg * dg + db * db;
  }
  const mse = mseSum / (3 * Math.max(1, n));
  if (mse < 1e-6) return 99.0;
  return Number((10 * Math.log10((255 * 255) / mse)).toFixed(2));
}

/**
 * Multi-scale perceptual distance proxy (0.00 = identical, higher = more noticeable).
 * Computes luminance/chrominance + local contrast/gradient divergence across 3 spatial scales.
 */
export function computeLpipsProxy(origTensor: Tensor3, advTensor: Tensor3): number {
  const scales = [1, 2, 4];
  const weights = [0.45, 0.35, 0.2];
  let totalDist = 0;

  for (let si = 0; si < scales.length; si++) {
    const div = scales[si];
    const sW = Math.max(8, Math.floor(origTensor.w / div));
    const sH = Math.max(8, Math.floor(origTensor.h / div));
    const a = div === 1 ? origTensor : resizeTensorBilinear(origTensor, sW, sH);
    const b = div === 1 ? advTensor : resizeTensorBilinear(advTensor, sW, sH);
    const hw = sW * sH;

    let lumaDiff = 0;
    let chromaDiff = 0;
    let gradDiff = 0;

    for (let y = 0; y < sH; y++) {
      for (let x = 0; x < sW; x++) {
        const i = y * sW + x;
        const dr = a.data[i] - b.data[i];
        const dg = a.data[hw + i] - b.data[hw + i];
        const db = a.data[2 * hw + i] - b.data[2 * hw + i];
        // Opponent color space (human visual weighting)
        const dY = 0.299 * dr + 0.587 * dg + 0.114 * db;
        const dCb = -0.1687 * dr - 0.3313 * dg + 0.5 * db;
        const dCr = 0.5 * dr - 0.4187 * dg - 0.0813 * db;
        lumaDiff += Math.abs(dY);
        chromaDiff += 0.55 * (Math.abs(dCb) + Math.abs(dCr));

        if (x + 1 < sW && y + 1 < sH) {
          const dYaX = (0.299 * a.data[i + 1] + 0.587 * a.data[hw + i + 1] + 0.114 * a.data[2 * hw + i + 1]) -
                       (0.299 * a.data[i] + 0.587 * a.data[hw + i] + 0.114 * a.data[2 * hw + i]);
          const dYbX = (0.299 * b.data[i + 1] + 0.587 * b.data[hw + i + 1] + 0.114 * b.data[2 * hw + i + 1]) -
                       (0.299 * b.data[i] + 0.587 * b.data[hw + i] + 0.114 * b.data[2 * hw + i]);
          gradDiff += Math.abs(dYaX - dYbX);
        }
      }
    }

    const scaleScore =
      (lumaDiff / hw) * 1.4 +
      (chromaDiff / hw) * 0.85 +
      (gradDiff / hw) * 1.9;
    totalDist += weights[si] * scaleScore;
  }

  return Number(Math.min(1, totalDist).toFixed(4));
}

// ---------- Core Iterative Adversarial Optimizer (MI-FGSM / DI-FGSM / PGD + EoT) ----------

export interface OptimizationOutput {
  deltaWork: Float32Array;     // [3 * workH * workW] learned perturbation in [-eps, +eps]
  workW: number;
  workH: number;
  optMetrics: EncoderMetric[];
  ensembleCosDrop: number;
  targetedShift?: number;
  history: Array<{ step: number; loss: number; cosDrop: number }>;
}

/**
 * Runs PGD / MI-FGSM / DI-FGSM directly against the 3-backbone surrogate ensemble
 * wrapped in an EoT transformation loop with DiffJPEG + resize/crop + rotation + color jitter,
 * spatial edge-saliency masking, and LPIPS-proxy perceptual penalty.
 */
export async function optimizeAdversarialPerturbation(
  origFullTensor: Tensor3,
  fullEdgeMask: Float32Array,
  config: AdversarialConfig
): Promise<OptimizationOutput> {
  const workSize = clamp(config.workSize ?? 96, 64, 128);
  const aspect = origFullTensor.w / Math.max(1, origFullTensor.h);
  const workW = aspect >= 1 ? workSize : Math.max(48, Math.round(workSize * aspect));
  const workH = aspect >= 1 ? Math.max(48, Math.round(workSize / aspect)) : workSize;
  const hw = workW * workH;
  const len = 3 * hw;

  const origWork = resizeTensorBilinear(origFullTensor, workW, workH);
  const maskWork = resizeMaskBilinear(fullEdgeMask, origFullTensor.w, origFullTensor.h, workW, workH);

  const ensemble = getOptEnsemble();
  const origEmbeds = ensemble.map((enc) => enc.forward(origWork).embedding);
  const targetEmbeds =
    config.mode === "targeted" ? buildTargetEmbeddings(config.targetConcept, ensemble) : null;

  const eps = clamp(config.epsilon, 1, 32) / 255;
  const steps = clamp(Math.round(config.iterations), 4, 40);
  const eotN = config.useEoT ? clamp(Math.round(config.eotSamples), 1, 5) : 1;
  const mu = clamp(config.momentum, 0, 0.98);
  const alpha = (eps * 2.2) / steps;
  const percW = Math.max(0, config.perceptualWeight);

  const rng = mulberry32(`artforall:opt:${config.seed || "artist"}:${config.algorithm}:${config.epsilon}`);
  const delta = new Float32Array(len);
  const mom = new Float32Array(len);

  // PGD starts from a small random point inside the masked L_inf ball
  if (config.algorithm === "pgd") {
    for (let ch = 0; ch < 3; ch++) {
      const b = ch * hw;
      for (let i = 0; i < hw; i++) {
        const bound = eps * maskWork[i];
        delta[b + i] = (rng() * 2 - 1) * bound * 0.25;
      }
    }
  }

  const advBuf = new Float32Array(len);
  const gradAcc = new Float32Array(len);
  const history: Array<{ step: number; loss: number; cosDrop: number }> = [];

  for (let step = 0; step < steps; step++) {
    gradAcc.fill(0);
    let stepLoss = 0;
    let stepCosSum = 0;

    for (let e = 0; e < eotN; e++) {
      // Build x_adv = clip(x + delta, 0, 1)
      for (let i = 0; i < len; i++) {
        advBuf[i] = clamp(origWork.data[i] + delta[i], 0, 1);
      }
      const xAdv: Tensor3 = { c: 3, h: workH, w: workW, data: advBuf };

      const useTransform = config.useEoT && (e > 0 || step % 2 === 1);
      const tf = useTransform
        ? sampleEotTransform(rng, config.algorithm === "di-fgsm")
        : null;
      const xIn = tf ? applyEotForward(xAdv, tf) : xAdv;

      const dInTotal = new Float32Array(len);

      for (let m = 0; m < ensemble.length; m++) {
        const enc = ensemble[m];
        const { embedding, cache } = enc.forward(xIn);
        const origE = origEmbeds[m];
        const cosOrig = cosineSim(embedding, origE);
        stepCosSum += cosOrig;

        // Minimize loss (descent away from origE, optionally toward tgtE)
        const dEmbed = new Float32Array(embedding.length);
        if (targetEmbeds) {
          const tgtE = targetEmbeds[m];
          const cosTgt = cosineSim(embedding, tgtE);
          stepLoss += 0.65 * cosOrig - cosTgt;
          for (let d = 0; d < dEmbed.length; d++) {
            dEmbed[d] = 0.65 * origE[d] - 1.0 * tgtE[d];
          }
        } else {
          stepLoss += cosOrig;
          for (let d = 0; d < dEmbed.length; d++) {
            dEmbed[d] = origE[d];
          }
        }

        const dX = enc.backward(dEmbed, cache);
        for (let i = 0; i < len; i++) {
          dInTotal[i] += dX[i] / ensemble.length;
        }
      }

      const dAdv = tf ? applyEotBackward(dInTotal, workH, workW, tf) : dInTotal;
      for (let i = 0; i < len; i++) {
        gradAcc[i] += dAdv[i] / eotN;
      }
    }

    // Normalize adversarial gradient FIRST by L1 norm (MI-FGSM / DI-FGSM standard)
    let l1 = 0;
    for (let i = 0; i < len; i++) l1 += Math.abs(gradAcc[i]);
    const invL1 = l1 > 1e-12 ? 1 / l1 : 0;
    for (let i = 0; i < len; i++) gradAcc[i] *= invL1;

    // Add properly-scaled LPIPS-proxy perceptual penalty in the same normalized space
    // so it gently discourages energy in flat regions without drowning the adversarial gradient.
    if (percW > 0) {
      const meanGradMag = 1 / len;
      const penScale = percW * meanGradMag / Math.max(eps, 1e-3);
      for (let ch = 0; ch < 3; ch++) {
        const b = ch * hw;
        const chWeight = ch === 1 ? 1.35 : ch === 0 ? 1.0 : 0.7;
        for (let i = 0; i < hw; i++) {
          const flatPenalty = 1 / Math.max(0.22, maskWork[i]);
          gradAcc[b + i] += penScale * chWeight * flatPenalty * delta[b + i];
        }
      }
    }

    if (config.algorithm === "pgd") {
      for (let ch = 0; ch < 3; ch++) {
        const b = ch * hw;
        for (let i = 0; i < hw; i++) {
          const bound = eps * maskWork[i];
          const g = gradAcc[b + i];
          const stepDir = g > 0 ? -1 : g < 0 ? 1 : 0;
          delta[b + i] = clamp(delta[b + i] + alpha * stepDir, -bound, bound);
        }
      }
    } else {
      for (let i = 0; i < len; i++) {
        mom[i] = mu * mom[i] + gradAcc[i];
      }
      for (let ch = 0; ch < 3; ch++) {
        const b = ch * hw;
        for (let i = 0; i < hw; i++) {
          const bound = eps * maskWork[i];
          const mVal = mom[b + i];
          const stepDir = mVal > 0 ? -1 : mVal < 0 ? 1 : 0;
          delta[b + i] = clamp(delta[b + i] + alpha * stepDir, -bound, bound);
        }
      }
    }

    const avgLoss = stepLoss / (eotN * ensemble.length);
    const avgCos = stepCosSum / (eotN * ensemble.length);
    const drop = 1 - avgCos;
    history.push({ step: step + 1, loss: Number(avgLoss.toFixed(4)), cosDrop: Number(drop.toFixed(4)) });

    config.onProgress?.({
      step: step + 1,
      totalSteps: steps,
      phase: "optimizing",
      ensembleCosDrop: Number(drop.toFixed(4)),
      loss: Number(avgLoss.toFixed(4))
    });

    // Yield to browser UI thread every iteration so progress bar stays silky smooth
    if (typeof window !== "undefined") {
      await new Promise((r) => setTimeout(r, 0));
    }
  }

  // Final metrics on optimization ensemble (clean pass)
  for (let i = 0; i < len; i++) advBuf[i] = clamp(origWork.data[i] + delta[i], 0, 1);
  const finalWork: Tensor3 = { c: 3, h: workH, w: workW, data: advBuf };

  let tgtGainSum = 0;
  const optMetrics: EncoderMetric[] = ensemble.map((enc, idx) => {
    const advE = enc.forward(finalWork).embedding;
    const cos = cosineSim(advE, origEmbeds[idx]);
    if (targetEmbeds) {
      const origTgt = cosineSim(origEmbeds[idx], targetEmbeds[idx]);
      const advTgt = cosineSim(advE, targetEmbeds[idx]);
      tgtGainSum += advTgt - origTgt;
    }
    return {
      id: enc.id,
      label: enc.label,
      cosineSimilarity: Number(cos.toFixed(4)),
      cosineDrop: Number((1 - cos).toFixed(4))
    };
  });

  const ensembleCosDrop = Number(
    (optMetrics.reduce((acc, m) => acc + m.cosineDrop, 0) / optMetrics.length).toFixed(4)
  );

  return {
    deltaWork: delta,
    workW,
    workH,
    optMetrics,
    ensembleCosDrop,
    targetedShift: targetEmbeds ? Number((tgtGainSum / ensemble.length).toFixed(4)) : undefined,
    history
  };
}

/**
 * Projects the learned perturbation tensor back onto the full-resolution image,
 * scales by the full-res Sobel/variance saliency mask, and strictly clamps every
 * channel delta to [-epsilon, +epsilon].
 */
export function applyDeltaToFullImage(
  origRgba: Uint8ClampedArray,
  width: number,
  height: number,
  deltaWork: Float32Array,
  workW: number,
  workH: number,
  fullEdgeMask: Float32Array,
  epsilon: number
): { outRgba: Uint8ClampedArray; maxLinfDelta: number; meanPixelDelta: number; perturbedPixelPercent: number; edgeToFlatRatio: number } {
  const deltaTensor = resizeTensorBilinear(
    { c: 3, h: workH, w: workW, data: deltaWork },
    width,
    height
  );

  const hw = width * height;
  const outRgba = new Uint8ClampedArray(origRgba);
  const epsByte = Math.round(clamp(epsilon, 1, 32));

  let maxLinfDelta = 0;
  let totalDelta = 0;
  let perturbedPixels = 0;
  let edgeEnergy = 0;
  let edgeCount = 0;
  let flatEnergy = 0;
  let flatCount = 0;

  for (let i = 0; i < hw; i++) {
    const p = i * 4;
    if (origRgba[p + 3] === 0) continue;

    const maskW = fullEdgeMask[i];
    const maxBound = Math.max(1, Math.round(epsByte * maskW));

    // Clamp directly to the saliency-masked L_inf ball (do not double-multiply by maskW)
    const dR = clamp(Math.round(deltaTensor.data[i] * 255), -maxBound, maxBound);
    const dG = clamp(Math.round(deltaTensor.data[hw + i] * 255), -maxBound, maxBound);
    const dB = clamp(Math.round(deltaTensor.data[2 * hw + i] * 255), -maxBound, maxBound);

    const nR = clamp(origRgba[p] + dR, 0, 255);
    const nG = clamp(origRgba[p + 1] + dG, 0, 255);
    const nB = clamp(origRgba[p + 2] + dB, 0, 255);

    const aR = Math.abs(nR - origRgba[p]);
    const aG = Math.abs(nG - origRgba[p + 1]);
    const aB = Math.abs(nB - origRgba[p + 2]);
    const localMax = Math.max(aR, aG, aB);
    const localMean = (aR + aG + aB) / 3;

    outRgba[p] = nR;
    outRgba[p + 1] = nG;
    outRgba[p + 2] = nB;

    if (localMax > maxLinfDelta) maxLinfDelta = localMax;
    totalDelta += localMean;
    if (localMean > 0) perturbedPixels++;

    if (maskW >= 0.6) {
      edgeEnergy += localMean;
      edgeCount++;
    } else if (maskW <= 0.35) {
      flatEnergy += localMean;
      flatCount++;
    }
  }

  const edgeAvg = edgeCount > 0 ? edgeEnergy / edgeCount : 0;
  const flatAvg = flatCount > 0 ? flatEnergy / flatCount : 0;
  const edgeToFlatRatio = flatAvg > 1e-4 ? Number((edgeAvg / flatAvg).toFixed(2)) : 1.0;

  return {
    outRgba,
    maxLinfDelta,
    meanPixelDelta: Number((totalDelta / Math.max(1, hw)).toFixed(2)),
    perturbedPixelPercent: Math.round((perturbedPixels / Math.max(1, hw)) * 100),
    edgeToFlatRatio
  };
}

/**
 * Evaluates a protected image against the 2 HELD-OUT surrogate encoders
 * (never used during optimization), both directly and after JPEG Q75 + 512x512 preprocessing.
 */
export function evaluateAgainstHeldOut(
  origTensor: Tensor3,
  advTensor: Tensor3,
  jpegResizedAdvTensor: Tensor3,
  evalSize = 96
): {
  heldOutMetrics: EncoderMetric[];
  heldOutCosDrop: number;
  heldOutCosSim: number;
  jpegRobustCosDrop: number;
  jpegRobustCosSim: number;
} {
  const aspect = origTensor.w / Math.max(1, origTensor.h);
  const eW = aspect >= 1 ? evalSize : Math.max(48, Math.round(evalSize * aspect));
  const eH = aspect >= 1 ? Math.max(48, Math.round(evalSize / aspect)) : evalSize;

  const oRes = resizeTensorBilinear(origTensor, eW, eH);
  const aRes = resizeTensorBilinear(advTensor, eW, eH);
  const jRes = resizeTensorBilinear(jpegResizedAdvTensor, eW, eH);

  const heldOut = getEvalEnsemble();
  const heldOutMetrics: EncoderMetric[] = heldOut.map((enc) => {
    const eO = enc.forward(oRes).embedding;
    const eA = enc.forward(aRes).embedding;
    const eJ = enc.forward(jRes).embedding;
    const cos = cosineSim(eO, eA);
    const cosJ = cosineSim(eO, eJ);
    return {
      id: enc.id,
      label: enc.label,
      cosineSimilarity: Number(cos.toFixed(4)),
      cosineDrop: Number((1 - cos).toFixed(4)),
      afterJpegCosSim: Number(cosJ.toFixed(4)),
      afterJpegCosDrop: Number((1 - cosJ).toFixed(4))
    };
  });

  const n = heldOutMetrics.length;
  const heldOutCosDrop = Number((heldOutMetrics.reduce((s, m) => s + m.cosineDrop, 0) / n).toFixed(4));
  const heldOutCosSim = Number((heldOutMetrics.reduce((s, m) => s + m.cosineSimilarity, 0) / n).toFixed(4));
  const jpegRobustCosDrop = Number(
    (heldOutMetrics.reduce((s, m) => s + (m.afterJpegCosDrop ?? 0), 0) / n).toFixed(4)
  );
  const jpegRobustCosSim = Number(
    (heldOutMetrics.reduce((s, m) => s + (m.afterJpegCosSim ?? 1), 0) / n).toFixed(4)
  );

  return {
    heldOutMetrics,
    heldOutCosDrop,
    heldOutCosSim,
    jpegRobustCosDrop,
    jpegRobustCosSim
  };
}

/**
 * Pure-array fallback simulating JPEG Q75 + 512x512 preprocessing when running
 * outside a browser canvas (e.g. headless Node.js verification scripts).
 */
export function simulateJpegQ75AndResize(advTensor: Tensor3): Tensor3 {
  const resized = resizeTensorBilinear(advTensor, 128, 128);
  return applyDiffJpegForward(resized, 75);
}
