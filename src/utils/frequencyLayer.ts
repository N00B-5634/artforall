/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

/**
 * Pure TypeScript 8x8 2D DCT + ViT Patch-Grid (14x14 / 16x16) Frequency Layer
 * Zero external dependencies — operates directly on Float32Array / ImageData buffers.
 *
 * Unlike random high-frequency RGB static (which JPEG quantization & resizing erase),
 * this layer injects structured, edge-masked perturbations into:
 *   1. Low-to-mid 8x8 2D DCT frequency bands (2 <= u + v <= 5), which survive JPEG Q75.
 *   2. Subtle sinusoidal phase shifts aligned to 14x14 (CLIP ViT-L/14) and 16x16 (ViT-B/16, SigLIP)
 *      patch-token boundaries.
 */

export interface FrequencyLayerOptions {
  /** Max allowed pixel delta reserved for the frequency + patch-grid layer (e.g. 4..7 byte units). */
  budget: number;
  /** Enable 8x8 2D DCT low-to-mid band (2..5) structured coefficient injection. */
  enableDct: boolean;
  /** Enable 14x14 & 16x16 ViT patch-grid boundary phase shifts. */
  enableVitPatch: boolean;
  /** Deterministic artist/image seed for unique perturbation phase alignment. */
  seed: string;
}

export interface FrequencyLayerResult {
  deltaRgb: Float32Array; // Length = width * height * 3, signed delta in [-budget, +budget] byte units
  dctBandsModified: number;
  vitPatchActive: boolean;
}

// Precompute orthonormal 8x8 DCT-II basis matrix C: DCT(B) = C * B * C^T
const DCT_C = new Float32Array(64);
for (let u = 0; u < 8; u++) {
  const alpha = u === 0 ? 1 / Math.sqrt(8) : Math.sqrt(2 / 8);
  for (let x = 0; x < 8; x++) {
    DCT_C[u * 8 + x] = alpha * Math.cos(((2 * x + 1) * u * Math.PI) / 16);
  }
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function createSeededRng(seedStr: string): () => number {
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

/**
 * Pure TypeScript Sobel edge magnitude + local 5x5 luminance variance mask.
 * Values sit in [floorVal, 1.0]: flat skies/backgrounds stay near floorVal,
 * detailed brushstrokes and textured edges approach 1.0.
 */
export function computeSobelVarianceMask(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  enabled = true,
  floorVal = 0.2
): Float32Array {
  const n = width * height;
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

  // Sobel edge gradient magnitude
  const edge = new Float32Array(n);
  let maxEdge = 1e-5;
  for (let y = 1; y < height - 1; y++) {
    const row = y * width;
    for (let x = 1; x < width - 1; x++) {
      const idx = row + x;
      const gx =
        -lum[idx - width - 1] + lum[idx - width + 1] -
        2 * lum[idx - 1] + 2 * lum[idx + 1] -
        lum[idx + width - 1] + lum[idx + width + 1];
      const gy =
        -lum[idx - width - 1] - 2 * lum[idx - width] - lum[idx - width + 1] +
        lum[idx + width - 1] + 2 * lum[idx + width] + lum[idx + width + 1];
      const mag = Math.sqrt(gx * gx + gy * gy);
      edge[idx] = mag;
      if (mag > maxEdge) maxEdge = mag;
    }
  }

  // Local 5x5 variance via separable sliding window sum / sq-sum
  const winR = 2;
  const varMap = new Float32Array(n);
  let maxVar = 1e-5;
  for (let y = 0; y < height; y++) {
    const y0 = Math.max(0, y - winR);
    const y1 = Math.min(height - 1, y + winR);
    for (let x = 0; x < width; x++) {
      const x0 = Math.max(0, x - winR);
      const x1 = Math.min(width - 1, x + winR);
      let sum = 0;
      let sumSq = 0;
      let cnt = 0;
      for (let yy = y0; yy <= y1; yy++) {
        const r = yy * width;
        for (let xx = x0; xx <= x1; xx++) {
          const v = lum[r + xx];
          sum += v;
          sumSq += v * v;
          cnt++;
        }
      }
      const mean = sum / cnt;
      const std = Math.sqrt(Math.max(0, sumSq / cnt - mean * mean));
      const idx = y * width + x;
      varMap[idx] = std;
      if (std > maxVar) maxVar = std;
    }
  }

  // Smooth combined saliency map with a 3x3 box filter to eliminate sharp mask seams
  const combined = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    const eNorm = Math.min(1, (edge[i] / maxEdge) * 2.8);
    const vNorm = Math.min(1, (varMap[i] / maxVar) * 2.6);
    combined[i] = 0.55 * eNorm + 0.45 * vNorm;
  }

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      let acc = 0;
      let cnt = 0;
      for (let dy = -1; dy <= 1; dy++) {
        const yy = y + dy;
        if (yy < 0 || yy >= height) continue;
        const r = yy * width;
        for (let dx = -1; dx <= 1; dx++) {
          const xx = x + dx;
          if (xx < 0 || xx >= width) continue;
          acc += combined[r + xx];
          cnt++;
        }
      }
      const s = acc / cnt;
      mask[y * width + x] = floorVal + (1 - floorVal) * Math.pow(Math.min(1, s * 1.3), 0.78);
    }
  }

  return mask;
}

/**
 * Forward 8x8 2D DCT: out = C * block * C^T
 */
function dct8x8Forward(block: Float32Array, tmp: Float32Array, out: Float32Array): void {
  for (let u = 0; u < 8; u++) {
    const cRow = u * 8;
    for (let col = 0; col < 8; col++) {
      let s = 0;
      for (let k = 0; k < 8; k++) s += DCT_C[cRow + k] * block[k * 8 + col];
      tmp[cRow + col] = s;
    }
  }
  for (let u = 0; u < 8; u++) {
    const tRow = u * 8;
    for (let v = 0; v < 8; v++) {
      const cRow = v * 8;
      let s = 0;
      for (let k = 0; k < 8; k++) s += tmp[tRow + k] * DCT_C[cRow + k];
      out[tRow + v] = s;
    }
  }
}

/**
 * Inverse 8x8 2D DCT: out = C^T * freq * C
 */
function dct8x8Inverse(freq: Float32Array, tmp: Float32Array, out: Float32Array): void {
  for (let r = 0; r < 8; r++) {
    for (let v = 0; v < 8; v++) {
      let s = 0;
      for (let k = 0; k < 8; k++) s += DCT_C[k * 8 + r] * freq[k * 8 + v];
      tmp[r * 8 + v] = s;
    }
  }
  for (let r = 0; r < 8; r++) {
    const tRow = r * 8;
    for (let col = 0; col < 8; col++) {
      let s = 0;
      for (let k = 0; k < 8; k++) s += tmp[tRow + k] * DCT_C[k * 8 + col];
      out[tRow + col] = s;
    }
  }
}

/**
 * Computes structured 8x8 2D DCT low-to-mid band (2..5) perturbations plus
 * 14x14 and 16x16 ViT patch-grid boundary phase shifts, weighted by the Sobel/variance mask.
 */
export function computeFrequencyAndVitDelta(
  rgba: Uint8ClampedArray,
  width: number,
  height: number,
  mask: Float32Array,
  options: FrequencyLayerOptions
): FrequencyLayerResult {
  const hw = width * height;
  const deltaRgb = new Float32Array(hw * 3);
  const budget = Math.max(0, options.budget);
  if (budget <= 0 || (!options.enableDct && !options.enableVitPatch)) {
    return { deltaRgb, dctBandsModified: 0, vitPatchActive: false };
  }

  const rng = createSeededRng(`afa-freq:${options.seed}:${width}x${height}`);
  const phase14 = rng() * Math.PI * 2;
  const phase16 = rng() * Math.PI * 2;
  let dctBandsModified = 0;

  // --- Stage 1: Exact 8x8 2D DCT low-to-mid frequency band (2 <= u + v <= 5) ---
  if (options.enableDct) {
    const dctAmp = budget * 0.78;
    const block = new Float32Array(64);
    const tmp = new Float32Array(64);
    const freq = new Float32Array(64);
    const recon = new Float32Array(64);
    const origBlock = new Float32Array(64);

    // Count target coefficients in bands u + v in [2, 5]
    for (let u = 0; u < 8; u++) {
      for (let v = 0; v < 8; v++) {
        const band = u + v;
        if (band >= 2 && band <= 5) dctBandsModified++;
      }
    }

    // Channel weights in opponent-like balance: preserve human luminance cleanly,
    // push slightly stronger energy in R/B chrominance channels.
    const chSignBase = [1.0, -0.58, 1.12];

    for (let by = 0; by < height; by += 8) {
      for (let bx = 0; bx < width; bx += 8) {
        // Compute mean edge/variance weight for this 8x8 block
        let blockMask = 0;
        let blockCnt = 0;
        for (let r = 0; r < 8 && by + r < height; r++) {
          const row = (by + r) * width;
          for (let col = 0; col < 8 && bx + col < width; col++) {
            blockMask += mask[row + bx + col];
            blockCnt++;
          }
        }
        const avgMask = blockCnt > 0 ? blockMask / blockCnt : 0.25;
        const blockPhase = Math.sin((bx >> 3) * 1.37 + (by >> 3) * 1.93 + phase14);
        const blockAlt = Math.cos((bx >> 3) * 2.11 - (by >> 3) * 1.13 + phase16);

        for (let ch = 0; ch < 3; ch++) {
          for (let r = 0; r < 8; r++) {
            const yy = Math.min(by + r, height - 1);
            const rowBase = yy * width;
            for (let col = 0; col < 8; col++) {
              const xx = Math.min(bx + col, width - 1);
              const val = rgba[(rowBase + xx) * 4 + ch] - 128;
              block[r * 8 + col] = val;
              origBlock[r * 8 + col] = val;
            }
          }

          dct8x8Forward(block, tmp, freq);

          // Inject structured coefficient perturbation strictly into bands 2 <= u + v <= 5
          // (DC u+v=0 and near-DC u+v=1 untouched to preserve color/exposure; high bands >5 untouched
          // because JPEG quantization wipes them out anyway.)
          for (let u = 0; u < 8; u++) {
            for (let v = 0; v < 8; v++) {
              const band = u + v;
              if (band < 2 || band > 5) continue;
              const idx = u * 8 + v;
              const coeffMag = Math.abs(freq[idx]);
              // Blend additive carrier with proportional coefficient shift so it rides natural textures
              const dir = ((u + v + (bx >> 3) + (by >> 3) + ch) & 1) === 0 ? 1 : -1;
              const harmonic = (u & 1) === 0 ? blockPhase : blockAlt;
              const bandWeight = band <= 3 ? 1.0 : band === 4 ? 0.85 : 0.65;
              const shift =
                (dir * (0.55 + 0.45 * harmonic) * dctAmp * 2.4 +
                  Math.sign(freq[idx] || dir) * Math.min(18, coeffMag * 0.14)) *
                bandWeight *
                avgMask *
                chSignBase[ch];
              freq[idx] += shift;
            }
          }

          dct8x8Inverse(freq, tmp, recon);

          // Write residual back into deltaRgb strictly masked per pixel
          for (let r = 0; r < 8; r++) {
            const yy = by + r;
            if (yy >= height) continue;
            const row = yy * width;
            for (let col = 0; col < 8; col++) {
              const xx = bx + col;
              if (xx >= width) continue;
              const pIdx = row + xx;
              const residual = recon[r * 8 + col] - origBlock[r * 8 + col];
              const m = mask[pIdx];
              deltaRgb[pIdx * 3 + ch] += clamp(residual * m, -budget * m, budget * m);
            }
          }
        }
      }
    }
  }

  // --- Stage 2: 14x14 and 16x16 Vision Transformer (ViT) Patch-Grid Phase Shifts ---
  if (options.enableVitPatch) {
    const vitAmp = budget * 0.42;
    for (let y = 0; y < height; y++) {
      const row = y * width;
      const py14 = y % 14;
      const py16 = y % 16;
      const tileY14 = Math.floor(y / 14);
      const tileY16 = Math.floor(y / 16);
      // Smooth wave peaking across 14x14 and 16x16 patch borders (zero seam discontinuity)
      const edgeY14 = Math.cos(((py14 + 0.5) / 14) * Math.PI * 2);
      const edgeY16 = Math.cos(((py16 + 0.5) / 16) * Math.PI * 2);

      for (let x = 0; x < width; x++) {
        const px14 = x % 14;
        const px16 = x % 16;
        const tileX14 = Math.floor(x / 14);
        const tileX16 = Math.floor(x / 16);
        const edgeX14 = Math.cos(((px14 + 0.5) / 14) * Math.PI * 2);
        const edgeX16 = Math.cos(((px16 + 0.5) / 16) * Math.PI * 2);

        const pIdx = row + x;
        const m = mask[pIdx];

        const shift14 =
          Math.sin(tileX14 * 1.618 + tileY14 * 2.414 + phase14) *
          (edgeX14 + edgeY14) *
          0.5;
        const shift16 =
          Math.cos(tileX16 * 1.912 - tileY16 * 1.414 + phase16) *
          (edgeX16 + edgeY16) *
          0.5;

        const comb = (shift14 * 0.55 + shift16 * 0.45) * vitAmp * m;
        const o = pIdx * 3;
        // Opponent-channel phase offset disrupts patch-token linear projections
        deltaRgb[o] = clamp(deltaRgb[o] + comb * 1.0, -budget * m, budget * m);
        deltaRgb[o + 1] = clamp(deltaRgb[o + 1] - comb * 0.48, -budget * m, budget * m);
        deltaRgb[o + 2] = clamp(deltaRgb[o + 2] - comb * 0.92, -budget * m, budget * m);
      }
    }
  }

  return {
    deltaRgb,
    dctBandsModified,
    vitPatchActive: options.enableVitPatch
  };
}

/**
 * Exact Peak Signal-to-Noise Ratio (PSNR) in decibels between two RGBA buffers.
 */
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
 * Measures max L_inf pixel delta, mean pixel delta, percent of modified pixels,
 * and ratio of perturbation energy on textured edges vs flat backgrounds.
 */
export function measurePerturbationStats(
  origRgba: Uint8ClampedArray,
  advRgba: Uint8ClampedArray,
  mask: Float32Array
): {
  maxLinfDelta: number;
  meanPixelDelta: number;
  perturbedPixelPercent: number;
  edgeToFlatRatio: number;
} {
  const hw = origRgba.length / 4;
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
    const aR = Math.abs(advRgba[p] - origRgba[p]);
    const aG = Math.abs(advRgba[p + 1] - origRgba[p + 1]);
    const aB = Math.abs(advRgba[p + 2] - origRgba[p + 2]);
    const localMax = Math.max(aR, aG, aB);
    const localMean = (aR + aG + aB) / 3;

    if (localMax > maxLinfDelta) maxLinfDelta = localMax;
    totalDelta += localMean;
    if (localMean > 0) perturbedPixels++;

    const m = mask[i];
    if (m >= 0.55) {
      edgeEnergy += localMean;
      edgeCount++;
    } else if (m <= 0.35) {
      flatEnergy += localMean;
      flatCount++;
    }
  }

  const edgeAvg = edgeCount > 0 ? edgeEnergy / edgeCount : 0;
  const flatAvg = flatCount > 0 ? flatEnergy / flatCount : 0;
  const edgeToFlatRatio = flatAvg > 1e-4 ? Number((edgeAvg / flatAvg).toFixed(2)) : 1.0;

  return {
    maxLinfDelta,
    meanPixelDelta: Number((totalDelta / Math.max(1, hw)).toFixed(2)),
    perturbedPixelPercent: Math.round((perturbedPixels / Math.max(1, hw)) * 100),
    edgeToFlatRatio
  };
}
