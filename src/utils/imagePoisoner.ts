/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import {
  computeFrequencyAndVitDelta,
  computePsnrDb,
  computeSobelVarianceMask,
  measurePerturbationStats
} from "./frequencyLayer";
import {
  TfjsAlgorithm,
  TfjsProgress,
  isVisionModelLoaded,
  optimizeWithTfjsMobileNet,
  verifyEmbeddingRoundTrip
} from "./tfjsPoisoner";
import {
  ArtistCreditMetadata,
  embedPngCreditMetadata,
  readPngCreditMetadata,
  uint8ToPngDataUrl
} from "./pngMetadata";

export type { ArtistCreditMetadata } from "./pngMetadata";
export type { TfjsAlgorithm, TfjsProgress } from "./tfjsPoisoner";
export { isVisionModelLoaded };

export type PoisonStrength = "subtle" | "balanced" | "strong" | "maximum";

export interface StrengthPreset {
  epsilon: number;   // L_inf budget in [10..16] byte units
  steps: number;     // tf.grad steps (15..30)
  dctBudget: number; // Portion of epsilon allocated to 8x8 DCT + ViT patch-grid layer
  label: string;
}

export const STRENGTH_PRESETS: Record<PoisonStrength, StrengthPreset> = {
  subtle: { epsilon: 10, steps: 15, dctBudget: 4, label: "ε = 10/255 · 15 steps" },
  balanced: { epsilon: 12, steps: 18, dctBudget: 5, label: "ε = 12/255 · 18 steps" },
  strong: { epsilon: 14, steps: 22, dctBudget: 6, label: "ε = 14/255 · 22 steps" },
  maximum: { epsilon: 16, steps: 28, dctBudget: 7, label: "ε = 16/255 · 28 steps" }
};

export interface PoisonOptions {
  strength: PoisonStrength;
  algorithm?: TfjsAlgorithm;
  epsilon?: number;          // Strict L_inf bound in byte units [10..16]
  steps?: number;            // 15..30 tf.grad optimization steps
  useEoT?: boolean;          // Random shift + resize (224/256/299) + quantization noise
  useEdgeMask?: boolean;     // Sobel edge + local 5x5 variance saliency mask
  useDctLayer?: boolean;     // Pure TS 8x8 2D DCT bands 2..5
  useVitPatchLayer?: boolean;// Pure TS 14x14 & 16x16 ViT patch-grid boundary shifts
  seedText?: string;
  /** Optional artist credit embedded into PNG iTXt/tEXt metadata chunks (no pixel overlay). */
  artistCredit?: ArtistCreditMetadata | null;
  maxDimension?: number;
  onProgress?: (info: TfjsProgress) => void;
}

export interface VerificationReport {
  modelName: string;
  backend: string;
  embeddingDim: number;
  algorithm: TfjsAlgorithm;
  stepsCompleted: number;
  epsilonBudget: number;
  maxLinfDelta: number;
  meanPixelDelta: number;
  perturbedPixelPercent: number;
  edgeToFlatRatio: number;
  psnrDb: number;
  cleanCosineSimilarity: number;
  cleanCosineDrop: number;
  jpeg224CosineSimilarity: number;
  jpeg224CosineDrop: number;
  jpegRoundTripDataUrl: string;
  dctBandsModified: number;
  vitPatchActive: boolean;
  eotEnabled: boolean;
  edgeMaskEnabled: boolean;
  history: Array<{ step: number; cosineSimilarity: number; cosineDrop: number }>;
}

export interface PoisonResult {
  pngDataUrl: string;
  pngBlob: Blob;
  originalDataUrl: string;
  originalFormat: string;
  width: number;
  height: number;
  outputSizeBytes: number;
  originalSizeBytes: number;
  metadataStripped: boolean;
  /** Verified artist credit fields embedded inside PNG iTXt/tEXt chunks. */
  embeddedMetadata?: Record<string, string>;
  protectionScore: number;
  meanPixelDelta: number;
  perturbedPixelPercent: number;
  processingTimeMs: number;
  strength: PoisonStrength;
  appliedLayers: string[];
  metrics: VerificationReport;
}

function clampByte(v: number): number {
  return v < 0 ? 0 : v > 255 ? 255 : Math.round(v);
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error("Could not read that image. Please try a JPG, PNG, WebP, or GIF."));
    };
    img.src = url;
  });
}

function canvasToPngBlob(canvas: HTMLCanvasElement): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) reject(new Error("Failed to export lossless PNG."));
        else resolve(blob);
      },
      "image/png"
    );
  });
}

/**
 * Bilinearly upsamples a [224, 224, 3] float32 perturbation tensor (HWC layout)
 * onto the full target image dimensions [width, height].
 */
function upsampleDelta224ToFull(
  delta224: Float32Array,
  width: number,
  height: number,
  outSize = 224
): Float32Array {
  const out = new Float32Array(width * height * 3);
  const scaleY = outSize / height;
  const scaleX = outSize / width;

  for (let y = 0; y < height; y++) {
    const fy = Math.max(0, Math.min(outSize - 1, (y + 0.5) * scaleY - 0.5));
    const y0 = Math.floor(fy);
    const y1 = Math.min(outSize - 1, y0 + 1);
    const wy = fy - y0;

    for (let x = 0; x < width; x++) {
      const fx = Math.max(0, Math.min(outSize - 1, (x + 0.5) * scaleX - 0.5));
      const x0 = Math.floor(fx);
      const x1 = Math.min(outSize - 1, x0 + 1);
      const wx = fx - x0;

      const i00 = (y0 * outSize + x0) * 3;
      const i01 = (y0 * outSize + x1) * 3;
      const i10 = (y1 * outSize + x0) * 3;
      const i11 = (y1 * outSize + x1) * 3;

      const w00 = (1 - wy) * (1 - wx);
      const w01 = (1 - wy) * wx;
      const w10 = wy * (1 - wx);
      const w11 = wy * wx;

      const dst = (y * width + x) * 3;
      out[dst] = delta224[i00] * w00 + delta224[i01] * w01 + delta224[i10] * w10 + delta224[i11] * w11;
      out[dst + 1] = delta224[i00 + 1] * w00 + delta224[i01 + 1] * w01 + delta224[i10 + 1] * w10 + delta224[i11 + 1] * w11;
      out[dst + 2] = delta224[i00 + 2] * w00 + delta224[i01 + 2] * w01 + delta224[i10 + 2] * w10 + delta224[i11 + 2] * w11;
    }
  }

  return out;
}

/**
 * Real client-side adversarial image protection pipeline:
 *   1. Strips EXIF/hidden metadata by rasterizing onto a clean HTML5 canvas.
 *   2. Computes a pure TypeScript Sobel edge + 5x5 local variance saliency mask.
 *   3. Runs real @tensorflow/tfjs tf.grad() PGD / MI-FGSM optimization against pretrained
 *      MobileNetV2 embeddings with EoT (random shift + 224/299 resize + quantization noise).
 *   4. Applies a pure TypeScript 8x8 2D DCT (low-to-mid bands 2..5) + 14x14/16x16 ViT
 *      patch-grid boundary phase-shift layer weighted by the Sobel/variance mask.
 *   5. Clamps combined perturbations strictly within [-epsilon, +epsilon] (L_inf bound).
 *   6. Verifies survival through a REAL JPEG Q75 compression round-trip + 224x224 resize
 *      using MobileNetV2 embeddings, reporting exact Cosine Similarity drop & PSNR (dB).
 */
export async function convertAndPoisonToPng(
  file: File,
  options: PoisonOptions
): Promise<PoisonResult> {
  const start = performance.now();
  const img = await loadImageFromFile(file);

  const preset = STRENGTH_PRESETS[options.strength] || STRENGTH_PRESETS.strong;
  const algorithm: TfjsAlgorithm = options.algorithm ?? "mi-fgsm";
  const epsilon = Math.max(8, Math.min(16, Math.round(options.epsilon ?? preset.epsilon)));
  const steps = Math.max(15, Math.min(30, Math.round(options.steps ?? preset.steps)));
  const useEoT = options.useEoT !== false;
  const useEdgeMask = options.useEdgeMask !== false;
  const useDctLayer = options.useDctLayer !== false;
  const useVitPatchLayer = options.useVitPatchLayer !== false;

  const maxDim = options.maxDimension ?? 1400;
  let width = img.naturalWidth || img.width;
  let height = img.naturalHeight || img.height;
  if (width > maxDim || height > maxDim) {
    const ratio = Math.min(maxDim / width, maxDim / height);
    width = Math.max(1, Math.round(width * ratio));
    height = Math.max(1, Math.round(height * ratio));
  }

  // Clean original canvas (strips all EXIF / GPS / camera metadata)
  const originalCanvas = document.createElement("canvas");
  originalCanvas.width = width;
  originalCanvas.height = height;
  const origCtx = originalCanvas.getContext("2d", { willReadFrequently: true });
  if (!origCtx) throw new Error("Canvas 2D context is not available.");
  origCtx.drawImage(img, 0, 0, width, height);
  const originalDataUrl = originalCanvas.toDataURL("image/png");
  const origRgba = origCtx.getImageData(0, 0, width, height).data;

  // Step 1: Pure TypeScript Sobel edge + local variance saliency mask
  const edgeMask = computeSobelVarianceMask(origRgba, width, height, useEdgeMask, 0.2);

  // Step 2: Real TensorFlow.js tf.grad() PGD / MI-FGSM against pretrained MobileNetV2
  const tfRes = await optimizeWithTfjsMobileNet(originalCanvas, edgeMask, width, height, {
    algorithm,
    epsilon,
    steps,
    useEoT,
    momentum: 0.9,
    onProgress: options.onProgress
  });

  // Step 3: Pure TypeScript 8x8 2D DCT (bands 2..5) + 14x14/16x16 ViT patch-grid layer
  options.onProgress?.({
    phase: "frequency-layer",
    step: steps,
    totalSteps: steps,
    cosineSimilarity: tfRes.optCosineSimilarity,
    cosineDrop: tfRes.optCosineDrop,
    message: "Applying 8×8 2D DCT & ViT patch-grid frequency layer..."
  });
  await new Promise((r) => setTimeout(r, 0));

  const gradDeltaFull = upsampleDelta224ToFull(tfRes.delta224Rgb, width, height, tfRes.width);
  const freqBudget = useDctLayer || useVitPatchLayer ? Math.min(preset.dctBudget, Math.round(epsilon * 0.45)) : 0;
  const freqRes = computeFrequencyAndVitDelta(origRgba, width, height, edgeMask, {
    budget: freqBudget,
    enableDct: useDctLayer,
    enableVitPatch: useVitPatchLayer,
    seed: options.seedText || "artforall"
  });

  // Combine TF.js gradient perturbation + DCT/ViT layer under strict L_inf * edgeMask clamp
  const outRgba = new Uint8ClampedArray(origRgba);
  const hw = width * height;
  for (let i = 0; i < hw; i++) {
    const p = i * 4;
    if (origRgba[p + 3] === 0) continue;
    const m = edgeMask[i];
    const maxBound = Math.max(1, Math.round(epsilon * m));
    const o = i * 3;

    const dR = Math.max(-maxBound, Math.min(maxBound, Math.round(gradDeltaFull[o] * 0.85 + freqRes.deltaRgb[o])));
    const dG = Math.max(-maxBound, Math.min(maxBound, Math.round(gradDeltaFull[o + 1] * 0.85 + freqRes.deltaRgb[o + 1])));
    const dB = Math.max(-maxBound, Math.min(maxBound, Math.round(gradDeltaFull[o + 2] * 0.85 + freqRes.deltaRgb[o + 2])));

    outRgba[p] = clampByte(origRgba[p] + dR);
    outRgba[p + 1] = clampByte(origRgba[p + 1] + dG);
    outRgba[p + 2] = clampByte(origRgba[p + 2] + dB);
  }

  const protectedCanvas = document.createElement("canvas");
  protectedCanvas.width = width;
  protectedCanvas.height = height;
  const pCtx = protectedCanvas.getContext("2d", { willReadFrequently: true });
  if (!pCtx) throw new Error("Canvas 2D context is not available.");
  pCtx.putImageData(new ImageData(outRgba, width, height), 0, 0);

  // Step 4: Real JPEG Q75 compression round-trip + 224x224 MobileNetV2 verification
  options.onProgress?.({
    phase: "verifying",
    step: steps,
    totalSteps: steps,
    cosineSimilarity: tfRes.optCosineSimilarity,
    cosineDrop: tfRes.optCosineDrop,
    message: "Verifying JPEG Q75 + 224×224 embedding shift..."
  });

  const verification = await verifyEmbeddingRoundTrip(originalCanvas, protectedCanvas, 0.75);
  const psnrDb = computePsnrDb(origRgba, outRgba);
  const stats = measurePerturbationStats(origRgba, outRgba, edgeMask);

  const rawPngBlob = await canvasToPngBlob(protectedCanvas);
  let pngBlob: Blob = rawPngBlob;
  let pngDataUrl: string;
  let embeddedMetadata: Record<string, string> | undefined;

  if (options.artistCredit && (options.artistCredit.author?.trim() || options.artistCredit.handle?.trim())) {
    const rawBytes = new Uint8Array(await rawPngBlob.arrayBuffer());
    const { bytes: creditedBytes } = embedPngCreditMetadata(rawBytes, options.artistCredit);
    // Read back chunks from the final PNG binary to confirm valid CRC-32 & UTF-8 fields
    embeddedMetadata = readPngCreditMetadata(creditedBytes);
    const safeBytes = new Uint8Array(creditedBytes);
    pngBlob = new Blob([safeBytes], { type: "image/png" });
    pngDataUrl = uint8ToPngDataUrl(safeBytes);
  } else {
    pngDataUrl = protectedCanvas.toDataURL("image/png");
  }
  const processingTimeMs = Math.round(performance.now() - start);

  // Score purely from measured MobileNetV2 embedding shift & JPEG Q75 survival
  const cleanScore = Math.min(50, Math.max(0, verification.cleanCosineDrop * 120));
  const jpegScore = Math.min(50, Math.max(0, verification.jpeg224CosineDrop * 140));
  const protectionScore = Math.min(100, Math.round(cleanScore + jpegScore));

  const appliedLayers: string[] = [
    "Lossless PNG & metadata stripped",
    `TF.js ${algorithm.toUpperCase()} (${steps} steps, ε=${epsilon}/255)`
  ];
  if (useEoT) appliedLayers.push("EoT (random shift, 224/299 resize, quantization)");
  if (useDctLayer) appliedLayers.push(`8×8 2D DCT (bands 2–5, ${freqRes.dctBandsModified} coeffs)`);
  if (useVitPatchLayer) appliedLayers.push("14×14 & 16×16 ViT patch-grid phase shifts");
  if (useEdgeMask) appliedLayers.push("Sobel edge & variance saliency mask");

  const metrics: VerificationReport = {
    modelName: verification.modelName,
    backend: tfRes.backend,
    embeddingDim: verification.embeddingDim,
    algorithm,
    stepsCompleted: tfRes.stepsCompleted,
    epsilonBudget: epsilon,
    maxLinfDelta: stats.maxLinfDelta,
    meanPixelDelta: stats.meanPixelDelta,
    perturbedPixelPercent: stats.perturbedPixelPercent,
    edgeToFlatRatio: stats.edgeToFlatRatio,
    psnrDb,
    cleanCosineSimilarity: verification.cleanCosineSimilarity,
    cleanCosineDrop: verification.cleanCosineDrop,
    jpeg224CosineSimilarity: verification.jpeg224CosineSimilarity,
    jpeg224CosineDrop: verification.jpeg224CosineDrop,
    jpegRoundTripDataUrl: verification.jpegRoundTripDataUrl,
    dctBandsModified: freqRes.dctBandsModified,
    vitPatchActive: freqRes.vitPatchActive,
    eotEnabled: useEoT,
    edgeMaskEnabled: useEdgeMask,
    history: tfRes.history
  };

  return {
    pngDataUrl,
    pngBlob,
    originalDataUrl,
    originalFormat: (file.type.split("/")[1] || file.name.split(".").pop() || "image").toUpperCase(),
    width,
    height,
    outputSizeBytes: pngBlob.size,
    originalSizeBytes: file.size,
    metadataStripped: true,
    embeddedMetadata,
    protectionScore,
    meanPixelDelta: stats.meanPixelDelta,
    perturbedPixelPercent: stats.perturbedPixelPercent,
    processingTimeMs,
    strength: options.strength,
    appliedLayers,
    metrics
  };
}
