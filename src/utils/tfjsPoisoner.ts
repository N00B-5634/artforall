/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import * as tf from "@tensorflow/tfjs";
import * as mobilenet from "@tensorflow-models/mobilenet";

/**
 * Real client-side TensorFlow.js PGD / MI-FGSM gradient optimizer using pretrained
 * MobileNetV2 vision embeddings (@tensorflow-models/mobilenet, 1280-dim feature vector).
 *
 * Uses tf.grad() directly through:
 *   perturbed image -> EoT (random shift + differentiable resize 224/299 + quantization noise)
 *                   -> MobileNetV2 AvgPool embedding -> cosine distance loss
 *
 * Every tensor created during the 15-30 optimization steps is strictly disposed via
 * tf.tidy() and explicit .dispose() calls to prevent WebGL memory leaks.
 */

export type TfjsAlgorithm = "mi-fgsm" | "pgd";

export interface TfjsProgress {
  phase: "loading-model" | "optimizing" | "frequency-layer" | "verifying";
  step: number;
  totalSteps: number;
  cosineSimilarity?: number;
  cosineDrop?: number;
  message?: string;
}

export interface TfjsOptimizationResult {
  /** Learned float32 perturbation of shape [224 * 224 * 3] in pixel byte units [-eps, +eps]. */
  delta224Rgb: Float32Array;
  width: number;
  height: number;
  stepsCompleted: number;
  algorithm: TfjsAlgorithm;
  embeddingDim: number;
  modelName: string;
  backend: string;
  optCosineSimilarity: number;
  optCosineDrop: number;
  history: Array<{ step: number; cosineSimilarity: number; cosineDrop: number }>;
}

export interface TfjsEmbeddingVerification {
  modelName: string;
  embeddingDim: number;
  cleanCosineSimilarity: number;
  cleanCosineDrop: number;
  jpeg224CosineSimilarity: number;
  jpeg224CosineDrop: number;
  jpegRoundTripDataUrl: string;
}

const OPT_SIZE = 224;
const EOT_SCALES = [224, 256, 299, 240];

let cachedModelPromise: Promise<mobilenet.MobileNet> | null = null;
let cachedModelInstance: mobilenet.MobileNet | null = null;

/**
 * Loads and caches MobileNetV2 (alpha 1.0, 1280-dim embedding) in the browser.
 * Prefers WebGL for hardware acceleration and gracefully falls back to CPU if unavailable.
 */
export async function loadVisionModel(
  onStatus?: (msg: string) => void
): Promise<mobilenet.MobileNet> {
  if (cachedModelInstance) return cachedModelInstance;
  if (cachedModelPromise) return cachedModelPromise;

  cachedModelPromise = (async () => {
    try {
      onStatus?.("Initializing TensorFlow.js backend...");
      await tf.ready();
      if (tf.getBackend() !== "webgl") {
        try {
          await tf.setBackend("webgl");
          await tf.ready();
        } catch {
          await tf.setBackend("cpu");
          await tf.ready();
        }
      }
      onStatus?.("Loading MobileNetV2 vision encoder...");
      const model = await mobilenet.load({ version: 2, alpha: 1.0 });
      cachedModelInstance = model;
      return model;
    } catch (err) {
      cachedModelPromise = null;
      throw err;
    }
  })();

  return cachedModelPromise;
}

export function isVisionModelLoaded(): boolean {
  return cachedModelInstance !== null;
}

function l2NormalizeTensor(v: tf.Tensor): tf.Tensor {
  const flat = tf.reshape(v, [-1]);
  const norm = tf.sqrt(tf.add(tf.sum(tf.square(flat)), 1e-12));
  return tf.div(flat, norm);
}

/**
 * Differentiable Expectation over Transformation (EoT) inside the tf.grad graph:
 *  - Slight random spatial shift (reflect-like edge padding + random slice)
 *  - Random differentiable bilinear resizing cycling through 224x224 / 299x299 / intermediate scales
 *  - Simulated quantization noise approximating JPEG / uint8 rounding
 */
function applyDifferentiableEoT(x224: tf.Tensor3D, step: number): tf.Tensor3D {
  const padPx = 8;
  const maxShift = padPx * 2;
  const dy = Math.floor(Math.random() * (maxShift + 1));
  const dx = Math.floor(Math.random() * (maxShift + 1));

  // Pad -> random crop shift (preserves full gradients through slice)
  const padded = tf.pad(
    x224,
    [
      [padPx, padPx],
      [padPx, padPx],
      [0, 0]
    ],
    0
  ) as tf.Tensor3D;
  const shifted = tf.slice(padded, [dy, dx, 0], [OPT_SIZE, OPT_SIZE, 3]) as tf.Tensor3D;

  // Random differentiable resize (224x224 / 256x256 / 299x299) then back to 224x224
  const targetScale = EOT_SCALES[(step + Math.floor(Math.random() * EOT_SCALES.length)) % EOT_SCALES.length];
  const scaled =
    targetScale === OPT_SIZE
      ? shifted
      : tf.image.resizeBilinear(shifted, [targetScale, targetScale], true);
  const resized224 =
    targetScale === OPT_SIZE
      ? scaled
      : tf.image.resizeBilinear(scaled, [OPT_SIZE, OPT_SIZE], true);

  // Simulated uint8 / JPEG quantization noise in pixel space [-2.2, +2.2]
  const qNoise = tf.randomUniform([OPT_SIZE, OPT_SIZE, 3], -2.2, 2.2, "float32");
  return tf.clipByValue(tf.add(resized224, qNoise), 0, 255) as tf.Tensor3D;
}

/**
 * Resizes a 2D canvas into a [224, 224, 3] float32 RGB tensor in [0, 255].
 */
function canvasToRgb224Tensor(source: HTMLCanvasElement | HTMLImageElement): tf.Tensor3D {
  const tmp = document.createElement("canvas");
  tmp.width = OPT_SIZE;
  tmp.height = OPT_SIZE;
  const ctx = tmp.getContext("2d", { willReadFrequently: true });
  if (!ctx) throw new Error("Canvas 2D context is not available.");
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = "high";
  ctx.drawImage(source, 0, 0, OPT_SIZE, OPT_SIZE);
  const pixels = tf.browser.fromPixels(tmp, 3);
  const asFloat = tf.cast(pixels, "float32") as tf.Tensor3D;
  pixels.dispose();
  return asFloat;
}

/**
 * Resizes a single-channel Float32Array saliency mask [srcW x srcH] to [224, 224, 1].
 */
function buildMask224Tensor(mask: Float32Array, srcW: number, srcH: number): tf.Tensor3D {
  const out = new Float32Array(OPT_SIZE * OPT_SIZE);
  const scaleY = srcH / OPT_SIZE;
  const scaleX = srcW / OPT_SIZE;
  for (let y = 0; y < OPT_SIZE; y++) {
    const sy = Math.min(srcH - 1, Math.floor(y * scaleY));
    const r = sy * srcW;
    const dstR = y * OPT_SIZE;
    for (let x = 0; x < OPT_SIZE; x++) {
      const sx = Math.min(srcW - 1, Math.floor(x * scaleX));
      out[dstR + x] = mask[r + sx];
    }
  }
  return tf.tensor3d(out, [OPT_SIZE, OPT_SIZE, 1], "float32");
}

function loadImageFromDataUrl(dataUrl: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to decode JPEG compression test image."));
    img.src = dataUrl;
  });
}

function cosineSimilarityArrays(a: Float32Array | Int32Array | Uint8Array, b: Float32Array | Int32Array | Uint8Array): number {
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
 * Runs real PGD or MI-FGSM gradient ascent via tf.grad() directly through MobileNetV2
 * to maximize the cosine distance between the original and perturbed image embeddings.
 */
export async function optimizeWithTfjsMobileNet(
  origCanvas: HTMLCanvasElement,
  edgeMaskFull: Float32Array,
  origW: number,
  origH: number,
  options: {
    algorithm: TfjsAlgorithm;
    epsilon: number;         // L_inf bound in byte units [10..16] (or [8..16])
    steps: number;           // Iterative gradient steps (15..30)
    useEoT: boolean;
    momentum?: number;
    onProgress?: (p: TfjsProgress) => void;
  }
): Promise<TfjsOptimizationResult> {
  const model = await loadVisionModel((msg) => {
    options.onProgress?.({
      phase: "loading-model",
      step: 0,
      totalSteps: options.steps,
      message: msg
    });
  });

  const epsilon = Math.max(4, Math.min(24, options.epsilon));
  const steps = Math.max(5, Math.min(40, Math.round(options.steps)));
  const mu = options.momentum ?? 0.9;
  const alpha = (epsilon * 2.0) / steps;

  const orig224 = canvasToRgb224Tensor(origCanvas);
  const mask224 = buildMask224Tensor(edgeMaskFull, origW, origH);

  // Compute reference normalized feature embedding for the unmodified artwork
  const origEmbedNorm = tf.tidy(() => {
    const raw = model.infer(orig224, true);
    return l2NormalizeTensor(raw);
  });
  const embeddingDim = origEmbedNorm.shape[0] ?? 1280;

  // Initialize delta (random small start inside masked L_inf ball for PGD, zeros for MI-FGSM)
  let delta: tf.Tensor3D = tf.tidy(() => {
    if (options.algorithm === "pgd") {
      const rand = tf.randomUniform([OPT_SIZE, OPT_SIZE, 3], -epsilon * 0.2, epsilon * 0.2, "float32");
      return tf.mul(rand, mask224) as tf.Tensor3D;
    }
    return tf.zeros([OPT_SIZE, OPT_SIZE, 3], "float32") as tf.Tensor3D;
  });

  let momentumBuf: tf.Tensor3D = tf.zeros([OPT_SIZE, OPT_SIZE, 3], "float32") as tf.Tensor3D;
  const history: Array<{ step: number; cosineSimilarity: number; cosineDrop: number }> = [];

  // Objective: maximize cosine distance = 1 - cos(emb_adv, emb_orig)
  const makeDistanceFn = (stepIdx: number) => (d: tf.Tensor): tf.Scalar => {
    const perturbed = tf.clipByValue(tf.add(orig224, d), 0, 255) as tf.Tensor3D;
    const eotInput = options.useEoT && stepIdx % 1 === 0
      ? applyDifferentiableEoT(perturbed, stepIdx)
      : perturbed;
    const advEmbed = l2NormalizeTensor(model.infer(eotInput, true));
    const cosSim = tf.sum(tf.mul(advEmbed, origEmbedNorm));
    return tf.sub(1, cosSim) as tf.Scalar;
  };

  let lastCosSim = 1.0;

  try {
    for (let step = 0; step < steps; step++) {
      const lossGradFn = tf.valueAndGrad(makeDistanceFn(step));

      const nextState = tf.tidy(() => {
        const { value, grad } = lossGradFn(delta);
        const g = grad as tf.Tensor3D;
        let nextDelta: tf.Tensor3D;
        let nextMom: tf.Tensor3D;

        if (options.algorithm === "pgd") {
          // Ascend cosine distance along sign(grad), masked by Sobel/variance saliency
          const stepUpdate = tf.mul(tf.sign(g), alpha);
          nextDelta = tf.add(delta, tf.mul(stepUpdate, mask224)) as tf.Tensor3D;
          nextMom = momentumBuf;
        } else {
          // MI-FGSM: L1-normalized gradient accumulation with momentum
          const l1 = tf.add(tf.sum(tf.abs(g)), 1e-12);
          const gNorm = tf.div(g, l1);
          nextMom = tf.add(tf.mul(momentumBuf, mu), gNorm) as tf.Tensor3D;
          const stepUpdate = tf.mul(tf.sign(nextMom), alpha);
          nextDelta = tf.add(delta, tf.mul(stepUpdate, mask224)) as tf.Tensor3D;
        }

        // Strict L_inf projection inside [-epsilon * mask, +epsilon * mask]
        const bound = tf.mul(mask224, epsilon);
        const clippedDelta = tf.maximum(tf.minimum(nextDelta, bound), tf.neg(bound)) as tf.Tensor3D;
        // Ensure x_orig + delta stays inside valid [0, 255] image range
        const validDelta = tf.sub(
          tf.clipByValue(tf.add(orig224, clippedDelta), 0, 255),
          orig224
        ) as tf.Tensor3D;

        return {
          distanceVal: value,
          validDelta,
          nextMom
        };
      });

      const distData = await nextState.distanceVal.data();
      nextState.distanceVal.dispose();

      const oldDelta = delta;
      delta = nextState.validDelta;
      oldDelta.dispose();

      if (options.algorithm !== "pgd") {
        const oldMom = momentumBuf;
        momentumBuf = nextState.nextMom;
        oldMom.dispose();
      }

      const cosDrop = Math.max(0, Math.min(2, distData[0]));
      lastCosSim = Number((1 - cosDrop).toFixed(4));
      history.push({
        step: step + 1,
        cosineSimilarity: lastCosSim,
        cosineDrop: Number(cosDrop.toFixed(4))
      });

      options.onProgress?.({
        phase: "optimizing",
        step: step + 1,
        totalSteps: steps,
        cosineSimilarity: lastCosSim,
        cosineDrop: Number(cosDrop.toFixed(4))
      });

      // Yield to event loop so React UI & progress bar repaint smoothly
      await new Promise((r) => setTimeout(r, 0));
    }

    // Measure clean cosine drop on unmodified (non-EoT) 224x224 forward pass
    const cleanEval = tf.tidy(() => {
      const adv224 = tf.clipByValue(tf.add(orig224, delta), 0, 255) as tf.Tensor3D;
      const emb = l2NormalizeTensor(model.infer(adv224, true));
      return tf.sum(tf.mul(emb, origEmbedNorm));
    });
    const cleanCosData = await cleanEval.data();
    cleanEval.dispose();
    const optCosineSimilarity = Number(cleanCosData[0].toFixed(4));
    const optCosineDrop = Number((1 - cleanCosData[0]).toFixed(4));

    const deltaData = await delta.data();
    return {
      delta224Rgb: new Float32Array(deltaData),
      width: OPT_SIZE,
      height: OPT_SIZE,
      stepsCompleted: steps,
      algorithm: options.algorithm,
      embeddingDim,
      modelName: "MobileNetV2 (alpha 1.0)",
      backend: tf.getBackend() || "cpu",
      optCosineSimilarity,
      optCosineDrop,
      history
    };
  } finally {
    orig224.dispose();
    mask224.dispose();
    origEmbedNorm.dispose();
    delta.dispose();
    momentumBuf.dispose();
  }
}

/**
 * Real diagnostic check:
 * Encodes the protected canvas through an actual JPEG quality 0.75 compression round-trip,
 * resizes to 224x224, extracts MobileNetV2 embeddings for:
 *   1. Original image (224x224)
 *   2. Protected PNG (224x224)
 *   3. Protected image after JPEG Q75 compression + resize to 224x224
 * and returns the actual measured Cosine Similarity drops.
 */
export async function verifyEmbeddingRoundTrip(
  origCanvas: HTMLCanvasElement,
  protectedCanvas: HTMLCanvasElement,
  jpegQuality = 0.75
): Promise<TfjsEmbeddingVerification> {
  const model = await loadVisionModel();

  // Real browser JPEG compression round-trip
  const jpegDataUrl = protectedCanvas.toDataURL("image/jpeg", jpegQuality);
  const jpegImg = await loadImageFromDataUrl(jpegDataUrl);

  const jpeg224Canvas = document.createElement("canvas");
  jpeg224Canvas.width = OPT_SIZE;
  jpeg224Canvas.height = OPT_SIZE;
  const jCtx = jpeg224Canvas.getContext("2d", { willReadFrequently: true });
  if (!jCtx) throw new Error("Canvas context unavailable for JPEG 224×224 verification.");
  jCtx.imageSmoothingEnabled = true;
  jCtx.imageSmoothingQuality = "high";
  jCtx.drawImage(jpegImg, 0, 0, OPT_SIZE, OPT_SIZE);
  const jpegRoundTripDataUrl = jpeg224Canvas.toDataURL("image/jpeg", jpegQuality);

  const origTensor = canvasToRgb224Tensor(origCanvas);
  const protTensor = canvasToRgb224Tensor(protectedCanvas);
  const jpegTensor = canvasToRgb224Tensor(jpeg224Canvas);

  const embedPair = tf.tidy(() => {
    const eOrig = l2NormalizeTensor(model.infer(origTensor, true));
    const eProt = l2NormalizeTensor(model.infer(protTensor, true));
    const eJpeg = l2NormalizeTensor(model.infer(jpegTensor, true));
    return { eOrig, eProt, eJpeg };
  });

  const [vOrig, vProt, vJpeg] = await Promise.all([
    embedPair.eOrig.data(),
    embedPair.eProt.data(),
    embedPair.eJpeg.data()
  ]);

  origTensor.dispose();
  protTensor.dispose();
  jpegTensor.dispose();
  embedPair.eOrig.dispose();
  embedPair.eProt.dispose();
  embedPair.eJpeg.dispose();

  const cleanCos = cosineSimilarityArrays(vOrig, vProt);
  const jpegCos = cosineSimilarityArrays(vOrig, vJpeg);

  return {
    modelName: "MobileNetV2 (alpha 1.0)",
    embeddingDim: vOrig.length,
    cleanCosineSimilarity: Number(cleanCos.toFixed(4)),
    cleanCosineDrop: Number((1 - cleanCos).toFixed(4)),
    jpeg224CosineSimilarity: Number(jpegCos.toFixed(4)),
    jpeg224CosineDrop: Number((1 - jpegCos).toFixed(4)),
    jpegRoundTripDataUrl
  };
}
