/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from "react";
import {
  ShieldCheck,
  Upload,
  Download,
  RefreshCw,
  Image as ImageIcon,
  Check,
  AlertCircle
} from "lucide-react";
import {
  convertAndPoisonToPng,
  isVisionModelLoaded,
  PoisonResult,
  PoisonStrength,
  STRENGTH_PRESETS,
  TfjsAlgorithm,
  TfjsProgress
} from "../utils/imagePoisoner";
import { ArtistProfile } from "../types";

interface ImageProtectStudioProps {
  activeArtist?: ArtistProfile | null;
  onUseForPost?: (result: PoisonResult) => void;
  onOpenAuthModal?: () => void;
}

export default function ImageProtectStudio({
  activeArtist,
  onUseForPost,
  onOpenAuthModal
}: ImageProtectStudioProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const runIdRef = useRef(0);

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [dragActive, setDragActive] = useState(false);

  // Real TF.js + DCT/ViT controls (no watermarks, no random static)
  const [strength, setStrength] = useState<PoisonStrength>("strong");
  const [algorithm, setAlgorithm] = useState<TfjsAlgorithm>("mi-fgsm");
  const [epsilon, setEpsilon] = useState<number>(STRENGTH_PRESETS.strong.epsilon);
  const [steps, setSteps] = useState<number>(STRENGTH_PRESETS.strong.steps);
  const [useEoT, setUseEoT] = useState(true);
  const [useEdgeMask, setUseEdgeMask] = useState(true);
  const [useDctLayer, setUseDctLayer] = useState(true);
  const [useVitPatchLayer, setUseVitPatchLayer] = useState(true);

  // Embedded PNG metadata credit (no visual pixel watermark)
  const defaultArtistName = activeArtist?.name || "";
  const defaultHandle = activeArtist?.handle
    ? `@${activeArtist.handle.replace(/^@/, "")}`
    : activeArtist?.watermarkText?.trim() || "";
  const [embedCredit, setEmbedCredit] = useState(true);
  const [creditAuthor, setCreditAuthor] = useState(defaultArtistName || defaultHandle || "");
  const [creditHandle, setCreditHandle] = useState(defaultHandle);

  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<TfjsProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<PoisonResult | null>(null);
  const [viewMode, setViewMode] = useState<"protected" | "compare" | "jpeg-check">("protected");
  const [sliderPos, setSliderPos] = useState(50);

  const seedId =
    activeArtist?.id || activeArtist?.handle || activeArtist?.name?.toLowerCase().replace(/[^a-z0-9]+/g, "") || "artist";

  useEffect(() => {
    if (activeArtist) {
      if (!creditAuthor) setCreditAuthor(activeArtist.name || "");
      if (!creditHandle && activeArtist.handle) setCreditHandle(`@${activeArtist.handle.replace(/^@/, "")}`);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeArtist?.id]);

  const handleStrengthChange = (next: PoisonStrength) => {
    setStrength(next);
    setEpsilon(STRENGTH_PRESETS[next].epsilon);
    setSteps(STRENGTH_PRESETS[next].steps);
  };

  const runProtection = async (file: File) => {
    const id = ++runIdRef.current;
    setProcessing(true);
    setError(null);
    setProgress({
      phase: isVisionModelLoaded() ? "optimizing" : "loading-model",
      step: 0,
      totalSteps: steps,
      message: isVisionModelLoaded() ? "Starting TF.js gradient loop..." : "Loading MobileNetV2 weights..."
    });

    try {
      const trimmedAuthor = creditAuthor.trim() || defaultArtistName;
      const trimmedHandle = creditHandle.trim() || defaultHandle;
      const artistCredit =
        embedCredit && (trimmedAuthor || trimmedHandle)
          ? {
              author: trimmedAuthor || trimmedHandle,
              handle: trimmedHandle || undefined,
              source: typeof window !== "undefined" ? window.location.origin : "ArtForAll",
              software: "ArtForAll"
            }
          : null;

      const res = await convertAndPoisonToPng(file, {
        strength,
        algorithm,
        epsilon,
        steps,
        useEoT,
        useEdgeMask,
        useDctLayer,
        useVitPatchLayer,
        seedText: seedId,
        artistCredit,
        maxDimension: 1400,
        onProgress: (info) => {
          if (runIdRef.current === id) setProgress(info);
        }
      });
      if (runIdRef.current !== id) return;
      setResult(res);
      setViewMode("protected");
    } catch (err: any) {
      if (runIdRef.current !== id) return;
      setError(
        err?.message ||
          "Could not run TensorFlow.js protection. Please check that your browser allows WebGL/network access to load MobileNetV2."
      );
    } finally {
      if (runIdRef.current === id) {
        setProcessing(false);
        setProgress(null);
      }
    }
  };

  useEffect(() => {
    if (sourceFile) {
      const timer = setTimeout(() => {
        runProtection(sourceFile);
      }, 280);
      return () => clearTimeout(timer);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strength, algorithm, epsilon, steps, useEoT, useEdgeMask, useDctLayer, useVitPatchLayer, embedCredit, creditAuthor, creditHandle]);

  const handleSelectFile = (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please select an image file (JPG, PNG, WebP, GIF, or BMP).");
      return;
    }
    setSourceFile(file);
    runProtection(file);
  };

  const handleDownload = () => {
    if (!result) return;
    const baseName = (sourceFile?.name || "artwork").replace(/\.[^.]+$/, "");
    const url = URL.createObjectURL(result.pngBlob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${baseName}-protected.png`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    URL.revokeObjectURL(url);
  };

  const formatKb = (bytes: number) =>
    bytes > 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
      : `${Math.round(bytes / 1024)} KB`;

  const progressPct = progress
    ? Math.min(100, Math.round((progress.step / Math.max(1, progress.totalSteps)) * 100))
    : 0;

  return (
    <div className="max-w-4xl mx-auto space-y-6 animate-fade-in" id="protect-studio">
      <div className="space-y-2">
        <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white text-balance">
          Adversarial image protection
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-400 max-w-2xl leading-relaxed">
          Runs real <code className="font-mono text-xs">tf.grad</code> PGD / MI-FGSM optimization in your browser against pretrained MobileNetV2 embeddings with EoT transformations, paired with an 8×8 2D DCT (bands 2–5) and 14×14 / 16×16 ViT patch-grid frequency layer weighted by a Sobel edge mask. No watermarks or random pixel static.
        </p>
      </div>

      {/* Main Studio Surface */}
      <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-5 sm:p-6 space-y-6">
        {!result ? (
          <div
            onDragEnter={(e) => { e.preventDefault(); setDragActive(true); }}
            onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
            onDragLeave={() => setDragActive(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragActive(false);
              handleSelectFile(e.dataTransfer.files?.[0] || null);
            }}
            onClick={() => !processing && fileInputRef.current?.click()}
            className={`border-2 border-dashed rounded-xl py-16 px-6 text-center cursor-pointer transition-colors ${
              dragActive
                ? "border-blue-600 bg-blue-50/50 dark:bg-blue-950/20"
                : "border-slate-300 dark:border-slate-700 hover:border-blue-500 bg-slate-50 dark:bg-slate-900/50"
            }`}
          >
            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => handleSelectFile(e.target.files?.[0] || null)}
            />
            <div className="w-12 h-12 rounded-full bg-emerald-600/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-3">
              {processing ? <RefreshCw className="w-6 h-6 animate-spin" /> : <Upload className="w-6 h-6" />}
            </div>
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              {processing
                ? progress?.phase === "loading-model"
                  ? progress.message || "Loading MobileNetV2..."
                  : progress?.phase === "frequency-layer"
                    ? "Applying 8×8 2D DCT & ViT patch-grid layer..."
                    : progress?.phase === "verifying"
                      ? "Compressing to JPEG Q75 + 224×224 & measuring drop..."
                      : `Optimizing ${algorithm.toUpperCase()} (${progress?.step ?? 0}/${progress?.totalSteps ?? steps})...`
                : "Drop an artwork here or click to browse"}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
              Runs locally with TensorFlow.js · Exports metadata-free lossless PNG
            </p>
            {processing && progress && (
              <div className="max-w-xs mx-auto mt-4 space-y-1.5">
                <div className="h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className="h-full bg-emerald-600 transition-all duration-150"
                    style={{ width: `${progress.phase === "loading-model" ? 15 : progressPct}%` }}
                  />
                </div>
                {progress.cosineDrop !== undefined && (
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    Step {progress.step}/{progress.totalSteps} · cos {progress.cosineSimilarity?.toFixed(3)} · Δ -{(progress.cosineDrop * 100).toFixed(1)}%
                  </p>
                )}
              </div>
            )}
          </div>
        ) : (
          <div className="space-y-5">
            {/* View Mode Switcher */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg">
                <button
                  type="button"
                  onClick={() => setViewMode("protected")}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    viewMode === "protected"
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  Protected PNG
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("compare")}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    viewMode === "compare"
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  Before / After
                </button>
                <button
                  type="button"
                  onClick={() => setViewMode("jpeg-check")}
                  className={`px-3 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                    viewMode === "jpeg-check"
                      ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                      : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  JPEG Q75 check
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setSourceFile(null);
                  setResult(null);
                }}
                className="text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer whitespace-nowrap"
              >
                Choose another image
              </button>
            </div>

            {/* Preview Frame */}
            <div className="relative rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
              {processing && (
                <div className="absolute inset-0 z-20 bg-white/75 dark:bg-black/65 backdrop-blur-xs flex flex-col items-center justify-center gap-2 px-6">
                  <div className="flex items-center gap-2 text-sm font-medium text-slate-900 dark:text-white">
                    <RefreshCw className="w-4 h-4 animate-spin text-emerald-600" />
                    <span>
                      {progress?.phase === "loading-model"
                        ? progress.message || "Loading MobileNetV2..."
                        : progress?.phase === "frequency-layer"
                          ? "Applying DCT & ViT patch layer..."
                          : progress?.phase === "verifying"
                            ? "Running JPEG Q75 + 224×224 check..."
                            : `Optimizing ${algorithm.toUpperCase()} (${progress?.step ?? 0}/${progress?.totalSteps ?? steps})`}
                    </span>
                  </div>
                  {progress && (
                    <div className="w-52 h-1.5 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                      <div
                        className="h-full bg-emerald-600 transition-all duration-150"
                        style={{ width: `${progress.phase === "loading-model" ? 15 : progressPct}%` }}
                      />
                    </div>
                  )}
                </div>
              )}

              {viewMode === "protected" && (
                <img
                  src={result.pngDataUrl}
                  alt="Protected PNG preview"
                  className="w-full max-h-[460px] object-contain mx-auto block"
                />
              )}

              {viewMode === "compare" && (
                <div className="relative select-none overflow-hidden">
                  <img
                    src={result.pngDataUrl}
                    alt="Protected version"
                    className="w-full max-h-[460px] object-contain mx-auto block"
                  />
                  <div
                    className="absolute inset-0 overflow-hidden"
                    style={{ clipPath: `inset(0 ${100 - sliderPos}% 0 0)` }}
                  >
                    <img
                      src={result.originalDataUrl}
                      alt="Original version"
                      className="w-full h-full max-h-[460px] object-contain mx-auto block"
                    />
                  </div>
                  <div
                    className="absolute inset-y-0 w-0.5 bg-white shadow-md pointer-events-none"
                    style={{ left: `${sliderPos}%` }}
                  />
                  <div className="absolute top-3 left-3 text-[11px] font-medium bg-black/65 text-white px-2.5 py-1 rounded-md">
                    Original
                  </div>
                  <div className="absolute top-3 right-3 text-[11px] font-medium bg-emerald-700/90 text-white px-2.5 py-1 rounded-md">
                    Protected PNG
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    value={sliderPos}
                    onChange={(e) => setSliderPos(Number(e.target.value))}
                    aria-label="Compare original and protected image"
                    className="absolute inset-0 w-full h-full opacity-0 cursor-ew-resize"
                  />
                </div>
              )}

              {viewMode === "jpeg-check" && (
                <div className="p-5 grid grid-cols-1 sm:grid-cols-2 gap-5 items-center">
                  <div className="space-y-2 text-center">
                    <img
                      src={result.metrics.jpegRoundTripDataUrl}
                      alt="Protected image after JPEG quality 75 compression and 224x224 resize"
                      className="w-56 h-56 object-cover mx-auto rounded-lg border border-slate-200 dark:border-slate-700"
                    />
                    <p className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Actual JPEG Q75 + 224×224 round-trip
                    </p>
                  </div>
                  <div className="space-y-3 text-xs text-slate-600 dark:text-slate-400">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white">
                      Compression survival check
                    </p>
                    <p className="leading-relaxed">
                      The protected canvas was encoded with <code className="font-mono text-[11px]">toDataURL('image/jpeg', 0.75)</code>, decoded, resized to 224×224, and re-embedded through {result.metrics.modelName}.
                    </p>
                    <div className="space-y-1.5 font-mono tabular-nums pt-1 border-t border-slate-200 dark:border-slate-800">
                      <div className="flex justify-between">
                        <span className="font-sans text-slate-500">Clean protected cosine sim</span>
                        <span className="text-slate-900 dark:text-white font-semibold">
                          {result.metrics.cleanCosineSimilarity.toFixed(4)} (-{(result.metrics.cleanCosineDrop * 100).toFixed(1)}%)
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans text-slate-500">After JPEG Q75 + 224×224</span>
                        <span className="text-emerald-700 dark:text-emerald-400 font-semibold">
                          {result.metrics.jpeg224CosineSimilarity.toFixed(4)} (-{(result.metrics.jpeg224CosineDrop * 100).toFixed(1)}%)
                        </span>
                      </div>
                      <div className="flex justify-between">
                        <span className="font-sans text-slate-500">PSNR fidelity</span>
                        <span className="text-slate-900 dark:text-white font-semibold">
                          {result.metrics.psnrDb.toFixed(2)} dB
                        </span>
                      </div>
                    </div>
                  </div>
                </div>
              )}
            </div>

            {/* Real MobileNetV2 Diagnostic Readout */}
            <div className="space-y-3 border-t border-slate-100 dark:border-slate-800/80 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h2 className="text-xs font-semibold text-slate-900 dark:text-white inline-flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  Embedding diagnostic ({result.metrics.modelName})
                </h2>
                <span className="text-xs text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                  {result.originalFormat} → PNG · {result.width}×{result.height} · {formatKb(result.outputSizeBytes)} · {(result.processingTimeMs / 1000).toFixed(1)}s
                </span>
              </div>

              <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Clean cosine drop</p>
                  <p className="mt-1 text-xl font-mono font-bold tabular-nums text-emerald-700 dark:text-emerald-400">
                    -{(result.metrics.cleanCosineDrop * 100).toFixed(1)}%
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                    sim {result.metrics.cleanCosineSimilarity.toFixed(3)}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">JPEG Q75 + 224×224</p>
                  <p className="mt-1 text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                    -{(result.metrics.jpeg224CosineDrop * 100).toFixed(1)}%
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                    sim {result.metrics.jpeg224CosineSimilarity.toFixed(3)}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">PSNR fidelity</p>
                  <p className="mt-1 text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                    {result.metrics.psnrDb.toFixed(1)}
                    <span className="text-xs font-normal text-slate-500 ml-1">dB</span>
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                    L∞ {result.metrics.maxLinfDelta}/{result.metrics.epsilonBudget}
                  </p>
                </div>

                <div className="p-3.5 rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800">
                  <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">Edge / flat ratio</p>
                  <p className="mt-1 text-xl font-mono font-bold tabular-nums text-slate-900 dark:text-white">
                    {result.metrics.edgeToFlatRatio.toFixed(2)}×
                  </p>
                  <p className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 mt-0.5">
                    {result.metrics.dctBandsModified} DCT coeffs
                  </p>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span className="inline-flex items-center gap-1 text-slate-700 dark:text-slate-300 font-medium">
                  <Check className="w-3.5 h-3.5 text-emerald-600" />
                  EXIF stripped
                </span>
                {result.embeddedMetadata && Object.keys(result.embeddedMetadata).length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-700 dark:text-slate-300">
                      Credit embedded: {result.embeddedMetadata.Author || result.embeddedMetadata.Artist}
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span className="font-mono">{result.metrics.backend} backend</span>
                <span aria-hidden="true">·</span>
                <span className="font-mono">{result.metrics.embeddingDim}-dim embedding</span>
                <span aria-hidden="true">·</span>
                <span>{result.metrics.algorithm.toUpperCase()} ({result.metrics.stepsCompleted} steps)</span>
              </div>

              {result.embeddedMetadata && Object.keys(result.embeddedMetadata).length > 0 && (
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800/70 grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-1 text-xs">
                  {Object.entries(result.embeddedMetadata).map(([key, value]) => (
                    <div key={key} className="flex items-baseline justify-between gap-3 py-0.5 min-w-0">
                      <span className="font-mono text-slate-500 dark:text-slate-400 shrink-0">{key}</span>
                      <span className="text-slate-800 dark:text-slate-200 truncate text-right">{value}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-3 pt-1">
              <button
                type="button"
                onClick={handleDownload}
                className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-full transition-colors inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
              >
                <Download className="w-4 h-4" />
                <span>Download Protected PNG</span>
              </button>

              {onUseForPost && (
                <button
                  type="button"
                  onClick={() => onUseForPost(result)}
                  className="px-5 py-2.5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 text-sm font-semibold rounded-full transition-opacity inline-flex items-center gap-2 cursor-pointer whitespace-nowrap"
                >
                  <ImageIcon className="w-4 h-4" />
                  <span>Post to feed</span>
                </button>
              )}
            </div>
          </div>
        )}

        {error && (
          <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-xl flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
        )}

        {/* Controls */}
        <div className="border-t border-slate-200 dark:border-slate-800 pt-5 space-y-5">
          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label className="text-xs font-semibold text-slate-900 dark:text-white">Strength preset</label>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {steps} steps · ε = {epsilon}/255
                </span>
              </div>
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg w-full">
                {(["subtle", "balanced", "strong", "maximum"] as PoisonStrength[]).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => handleStrengthChange(level)}
                    className={`flex-1 px-2.5 py-1.5 text-xs font-semibold rounded-md capitalize transition-colors cursor-pointer whitespace-nowrap ${
                      strength === level
                        ? level === "maximum"
                          ? "bg-emerald-600 text-white shadow-xs"
                          : "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="epsilon-slider" className="text-xs font-semibold text-slate-900 dark:text-white">
                  Perturbation budget (L∞)
                </label>
                <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  ε = {epsilon}/255
                </span>
              </div>
              <input
                id="epsilon-slider"
                type="range"
                min={10}
                max={16}
                step={1}
                value={epsilon}
                onChange={(e) => setEpsilon(Number(e.target.value))}
                className="w-full accent-emerald-600 cursor-pointer"
              />
              <div className="flex justify-between text-[11px] font-mono text-slate-400">
                <span>10/255</span>
                <span>13/255</span>
                <span>16/255</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
            <div className="space-y-2">
              <label className="text-xs font-semibold text-slate-900 dark:text-white block">TF.js optimizer</label>
              <div className="inline-flex items-center gap-1 p-1 bg-slate-100 dark:bg-slate-900 rounded-lg w-full">
                {(
                  [
                    { id: "mi-fgsm", label: "MI-FGSM (momentum)" },
                    { id: "pgd", label: "PGD" }
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setAlgorithm(opt.id)}
                    className={`flex-1 px-2.5 py-1.5 text-xs font-semibold rounded-md transition-colors cursor-pointer whitespace-nowrap ${
                      algorithm === opt.id
                        ? "bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs"
                        : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <label htmlFor="steps-slider" className="text-xs font-semibold text-slate-900 dark:text-white">
                  Gradient ascent steps (tf.grad)
                </label>
                <span className="text-xs font-mono tabular-nums font-semibold text-slate-900 dark:text-white">
                  {steps} steps
                </span>
              </div>
              <input
                id="steps-slider"
                type="range"
                min={15}
                max={30}
                step={1}
                value={steps}
                onChange={(e) => setSteps(Number(e.target.value))}
                className="w-full accent-emerald-600 cursor-pointer"
              />
              <div className="flex justify-between text-[11px] font-mono text-slate-400">
                <span>15 steps</span>
                <span>22</span>
                <span>30 steps</span>
              </div>
            </div>
          </div>

          {/* Pipeline Layer Toggles */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/60 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={useEoT}
                onChange={(e) => setUseEoT(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-emerald-600 rounded"
              />
              <div>
                <span className="text-sm font-medium text-slate-900 dark:text-white block">Expectation over Transformation (EoT)</span>
                <span className="text-xs text-slate-500 dark:text-slate-400">Random 224/299 resize, shift, and quantization noise inside every tf.grad step.</span>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/60 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={useEdgeMask}
                onChange={(e) => setUseEdgeMask(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-emerald-600 rounded"
              />
              <div>
                <span className="text-sm font-medium text-slate-900 dark:text-white block">Sobel edge & variance mask</span>
                <span className="text-xs text-slate-500 dark:text-slate-400">Hides perturbations inside textured strokes instead of flat backgrounds.</span>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/60 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={useDctLayer}
                onChange={(e) => setUseDctLayer(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-emerald-600 rounded"
              />
              <div>
                <span className="text-sm font-medium text-slate-900 dark:text-white block">8×8 2D DCT (bands 2–5)</span>
                <span className="text-xs text-slate-500 dark:text-slate-400">Pure TypeScript frequency injection tuned to survive JPEG quantization.</span>
              </div>
            </label>

            <label className="flex items-start gap-3 p-3.5 rounded-xl border border-slate-200 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-900/60 cursor-pointer transition-colors">
              <input
                type="checkbox"
                checked={useVitPatchLayer}
                onChange={(e) => setUseVitPatchLayer(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-emerald-600 rounded"
              />
              <div>
                <span className="text-sm font-medium text-slate-900 dark:text-white block">14×14 & 16×16 ViT patch boundaries</span>
                <span className="text-xs text-slate-500 dark:text-slate-400">Subtle phase shifts across Vision Transformer token grid edges.</span>
              </div>
            </label>
          </div>

          {/* Embedded PNG Metadata Credit (zero visual overlay) */}
          <div className="pt-4 border-t border-slate-100 dark:border-slate-800/80 space-y-3">
            <label className="flex items-start gap-3 cursor-pointer">
              <input
                type="checkbox"
                checked={embedCredit}
                onChange={(e) => setEmbedCredit(e.target.checked)}
                className="mt-0.5 w-4 h-4 accent-emerald-600 rounded"
              />
              <div>
                <span className="text-sm font-medium text-slate-900 dark:text-white block">
                  Embed artist credit in PNG metadata
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Camera/EXIF data is stripped, then your name, handle, and copyright are written into standard PNG <code className="font-mono text-[11px]">iTXt</code>/<code className="font-mono text-[11px]">tEXt</code> chunks—zero visible overlay on the artwork.
                </span>
              </div>
            </label>

            {embedCredit && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pl-7">
                <input
                  type="text"
                  value={creditAuthor}
                  onChange={(e) => setCreditAuthor(e.target.value)}
                  placeholder="Artist name (e.g. Maya Lin)"
                  maxLength={120}
                  aria-label="Artist name for PNG metadata"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-600"
                />
                <input
                  type="text"
                  value={creditHandle}
                  onChange={(e) => setCreditHandle(e.target.value)}
                  placeholder="Handle (e.g. @mayalin)"
                  maxLength={80}
                  aria-label="Artist handle for PNG metadata"
                  className="w-full px-3 py-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-600"
                />
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Sign-up Nudge for Guests */}
      {!activeArtist && onOpenAuthModal && (
        <div className="bg-blue-600 text-white rounded-2xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-0.5">
            <p className="font-display font-bold text-base">Ready to share your protected art?</p>
            <p className="text-xs text-blue-100">
              Create a free account to publish protected PNGs and connect across the open network.
            </p>
          </div>
          <button
            type="button"
            onClick={onOpenAuthModal}
            className="px-5 py-2 bg-white text-blue-700 text-xs font-bold rounded-full hover:bg-blue-50 transition-colors cursor-pointer shrink-0 self-start sm:self-center whitespace-nowrap"
          >
            Sign up free
          </button>
        </div>
      )}
    </div>
  );
}
