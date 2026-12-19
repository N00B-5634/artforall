/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useRef, useEffect } from "react";
import { Upload, ShieldCheck, RefreshCw, Check, X, AlertCircle } from "lucide-react";
import { Artwork, ArtistProfile } from "../types";
import {
  convertAndPoisonToPng,
  isVisionModelLoaded,
  PoisonResult,
  PoisonStrength,
  STRENGTH_PRESETS,
  TfjsAlgorithm,
  TfjsProgress
} from "../utils/imagePoisoner";
import UserAvatar from "./UserAvatar";

interface UploadFormProps {
  onAddArtwork: (art: Omit<Artwork, "id" | "createdAt">) => void;
  activeArtist: ArtistProfile;
  isAdmin?: boolean;
  profiles?: ArtistProfile[];
  initialProtected?: PoisonResult | null;
  onClearInitialProtected?: () => void;
}

export default function UploadForm({
  onAddArtwork,
  activeArtist,
  isAdmin = false,
  profiles = [],
  initialProtected,
  onClearInitialProtected
}: UploadFormProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const runIdRef = useRef(0);

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [tagsInput, setTagsInput] = useState("");
  const [priceInput, setPriceInput] = useState("");
  const [selectedArtistId, setSelectedArtistId] = useState(activeArtist.id);

  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [strength, setStrength] = useState<PoisonStrength>(initialProtected?.strength || "strong");
  const [algorithm, setAlgorithm] = useState<TfjsAlgorithm>(initialProtected?.metrics.algorithm || "mi-fgsm");
  const [useEoT, setUseEoT] = useState(true);
  const [useEdgeMask, setUseEdgeMask] = useState(true);
  const [useDctLayer, setUseDctLayer] = useState(true);
  const [useVitPatchLayer, setUseVitPatchLayer] = useState(true);
  const [embedCredit, setEmbedCredit] = useState(true);

  const [protectedResult, setProtectedResult] = useState<PoisonResult | null>(initialProtected || null);
  const [processing, setProcessing] = useState(false);
  const [progress, setProgress] = useState<TfjsProgress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);

  const targetArtist =
    (isAdmin && profiles.find((p) => p.id === selectedArtistId)) || activeArtist;
  const handle =
    targetArtist.handle || targetArtist.name.toLowerCase().replace(/[^a-z0-9]+/g, "");

  useEffect(() => {
    if (initialProtected) {
      setProtectedResult(initialProtected);
      setStrength(initialProtected.strength);
      setAlgorithm(initialProtected.metrics.algorithm);
    }
  }, [initialProtected]);

  const processFile = async (file: File) => {
    const id = ++runIdRef.current;
    const preset = STRENGTH_PRESETS[strength];
    setProcessing(true);
    setError(null);
    setProgress({
      phase: isVisionModelLoaded() ? "optimizing" : "loading-model",
      step: 0,
      totalSteps: preset.steps,
      message: isVisionModelLoaded() ? "Optimizing..." : "Loading MobileNetV2..."
    });

    try {
      const res = await convertAndPoisonToPng(file, {
        strength,
        algorithm,
        epsilon: preset.epsilon,
        steps: preset.steps,
        useEoT,
        useEdgeMask,
        useDctLayer,
        useVitPatchLayer,
        seedText: targetArtist.id || handle,
        artistCredit: embedCredit
          ? {
              author: targetArtist.name,
              handle: `@${handle.replace(/^@/, "")}`,
              title: title.trim() || undefined,
              source: typeof window !== "undefined" ? window.location.origin : "ArtForAll",
              software: "ArtForAll"
            }
          : null,
        maxDimension: 1200,
        onProgress: (info) => {
          if (runIdRef.current === id) setProgress(info);
        }
      });
      if (runIdRef.current !== id) return;
      setProtectedResult(res);
    } catch (err: any) {
      if (runIdRef.current !== id) return;
      setError(err?.message || "Could not protect that image with TensorFlow.js.");
    } finally {
      if (runIdRef.current === id) {
        setProcessing(false);
        setProgress(null);
      }
    }
  };

  useEffect(() => {
    if (sourceFile) {
      const timer = setTimeout(() => processFile(sourceFile), 220);
      return () => clearTimeout(timer);
    }
    return undefined;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [strength, algorithm, useEoT, useEdgeMask, useDctLayer, useVitPatchLayer, embedCredit, selectedArtistId]);

  const handleFileSelect = (file: File | null) => {
    if (!file) return;
    if (!file.type.startsWith("image/")) {
      setError("Please select an image file (JPG, PNG, WebP, GIF, or BMP).");
      return;
    }
    onClearInitialProtected?.();
    setSourceFile(file);
    processFile(file);
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setError("Add a short title for your post.");
      return;
    }
    if (!protectedResult) {
      setError("Please add an image to post.");
      return;
    }

    const tags = tagsInput
      .split(/[,#\s]+/)
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .slice(0, 12);

    const numericPrice = priceInput.trim() ? Math.max(0, Number(priceInput) || 0) : 0;

    onAddArtwork({
      title: title.trim(),
      artistId: targetArtist.id,
      artistName: targetArtist.name,
      artistHandle: handle,
      description: description.trim(),
      tags,
      imageUrl: protectedResult.pngDataUrl,
      price: numericPrice,
      monetaryAddress:
        targetArtist.cryptoWallets?.xmr || targetArtist.monetaryAddress || "",
      likes: [],
      reposts: [],
      bookmarks: [],
      comments: [],
      protection: {
        convertedToPng: true,
        metadataStripped: true,
        strength: protectedResult.strength,
        layers: protectedResult.appliedLayers,
        originalFormat: protectedResult.originalFormat,
        protectionScore: protectedResult.protectionScore,
        signatureEmbedded: Boolean(protectedResult.embeddedMetadata && Object.keys(protectedResult.embeddedMetadata).length > 0),
        algorithm: protectedResult.metrics.algorithm,
        epsilon: protectedResult.metrics.epsilonBudget,
        psnrDb: protectedResult.metrics.psnrDb,
        heldOutCosDrop: protectedResult.metrics.cleanCosineDrop,
        jpegRobustCosDrop: protectedResult.metrics.jpeg224CosineDrop
      }
    });

    onClearInitialProtected?.();
  };

  const formatKb = (bytes: number) =>
    bytes > 1024 * 1024
      ? `${(bytes / (1024 * 1024)).toFixed(2)} MB`
      : `${Math.round(bytes / 1024)} KB`;

  return (
    <div className="max-w-xl mx-auto animate-fade-in">
      <form
        onSubmit={handleSubmit}
        className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden"
      >
        <div className="px-5 py-4 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <UserAvatar name={targetArtist.name} avatarUrl={targetArtist.avatarUrl} size="sm" />
            <div>
              <h1 className="font-display text-base font-bold text-slate-900 dark:text-white leading-tight">
                Post artwork
              </h1>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                TF.js MobileNetV2 + 8×8 DCT / ViT patch protection
              </p>
            </div>
          </div>
          {isAdmin && profiles.length > 1 && (
            <select
              value={selectedArtistId}
              onChange={(e) => setSelectedArtistId(e.target.value)}
              className="text-xs bg-slate-100 dark:bg-slate-900 text-slate-800 dark:text-slate-200 rounded-lg px-2.5 py-1.5 focus:outline-none"
            >
              {profiles.map((p) => (
                <option key={p.id} value={p.id}>
                  Post as {p.name}
                </option>
              ))}
            </select>
          )}
        </div>

        <div className="p-5 space-y-5">
          {!protectedResult ? (
            <div
              onDragEnter={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragOver={(e) => { e.preventDefault(); setDragActive(true); }}
              onDragLeave={() => setDragActive(false)}
              onDrop={(e) => {
                e.preventDefault();
                setDragActive(false);
                handleFileSelect(e.dataTransfer.files?.[0] || null);
              }}
              onClick={() => !processing && fileInputRef.current?.click()}
              className={`border-2 border-dashed rounded-xl py-12 px-6 text-center cursor-pointer transition-colors ${
                dragActive
                  ? "border-blue-600 bg-blue-50/50 dark:bg-blue-950/20"
                  : "border-slate-300 dark:border-slate-700 hover:border-blue-500 bg-slate-50 dark:bg-slate-900/40"
              }`}
            >
              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => handleFileSelect(e.target.files?.[0] || null)}
              />
              <div className="w-11 h-11 rounded-full bg-emerald-600/10 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto mb-2.5">
                {processing ? <RefreshCw className="w-5 h-5 animate-spin" /> : <Upload className="w-5 h-5" />}
              </div>
              <p className="text-sm font-semibold text-slate-900 dark:text-white">
                {processing
                  ? progress?.phase === "loading-model"
                    ? progress.message || "Loading MobileNetV2..."
                    : progress?.phase === "verifying"
                      ? "Checking JPEG Q75 survival..."
                      : `Optimizing (${progress?.step ?? 0}/${progress?.totalSteps ?? 0})...`
                  : "Add your artwork"}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 mt-1">
                Drop a JPG, PNG, WebP, or GIF here
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              <div className="relative rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                {processing && (
                  <div className="absolute inset-0 z-10 bg-white/75 dark:bg-black/65 backdrop-blur-xs flex items-center justify-center text-xs font-medium text-slate-900 dark:text-white gap-2">
                    <RefreshCw className="w-4 h-4 animate-spin text-emerald-600" />
                    <span>
                      {progress?.phase === "loading-model"
                        ? "Loading MobileNetV2..."
                        : progress?.phase === "verifying"
                          ? "Verifying JPEG Q75..."
                          : `Optimizing ${progress?.step ?? 0}/${progress?.totalSteps ?? 0}...`}
                    </span>
                  </div>
                )}
                <img
                  src={protectedResult.pngDataUrl}
                  alt="Protected PNG preview"
                  className="w-full max-h-80 object-contain mx-auto block"
                />
                <button
                  type="button"
                  onClick={() => {
                    setSourceFile(null);
                    setProtectedResult(null);
                    onClearInitialProtected?.();
                  }}
                  className="absolute top-2.5 right-2.5 p-1.5 rounded-full bg-black/60 hover:bg-black/80 text-white cursor-pointer"
                  aria-label="Remove image"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                <span className="inline-flex items-center gap-1 font-sans font-medium text-emerald-700 dark:text-emerald-400">
                  <Check className="w-3.5 h-3.5" />
                  Δcos -{(protectedResult.metrics.cleanCosineDrop * 100).toFixed(1)}%
                </span>
                <span aria-hidden="true">·</span>
                <span>JPEG75 -{(protectedResult.metrics.jpeg224CosineDrop * 100).toFixed(1)}%</span>
                <span aria-hidden="true">·</span>
                <span>{protectedResult.metrics.psnrDb.toFixed(1)} dB</span>
                <span aria-hidden="true">·</span>
                <span>{formatKb(protectedResult.outputSizeBytes)}</span>
              </div>
            </div>
          )}

          {/* Protection Controls */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-900/60 border border-slate-200 dark:border-slate-800 p-4 space-y-3">
            <div className="flex items-center justify-between gap-3 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>TF.js + DCT shield</span>
              </div>
              <div className="inline-flex items-center gap-0.5 p-0.5 bg-slate-200/70 dark:bg-slate-800 rounded-lg flex-wrap">
                {(["subtle", "balanced", "strong", "maximum"] as PoisonStrength[]).map((level) => (
                  <button
                    key={level}
                    type="button"
                    onClick={() => setStrength(level)}
                    className={`px-2.5 py-1 text-[11px] font-semibold rounded-md capitalize cursor-pointer transition-colors ${
                      strength === level
                        ? level === "maximum"
                          ? "bg-emerald-600 text-white shadow-xs"
                          : "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-xs"
                        : "text-slate-600 dark:text-slate-400"
                    }`}
                  >
                    {level}
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2 text-xs text-slate-700 dark:text-slate-300">
              <select
                value={algorithm}
                onChange={(e) => setAlgorithm(e.target.value as TfjsAlgorithm)}
                aria-label="TF.js optimizer algorithm"
                className="col-span-2 text-xs bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-lg px-2.5 py-1.5 text-slate-800 dark:text-slate-200 focus:outline-none"
              >
                <option value="mi-fgsm">MI-FGSM optimizer (tf.grad + momentum)</option>
                <option value="pgd">PGD optimizer (tf.grad)</option>
              </select>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={useEoT} onChange={(e) => setUseEoT(e.target.checked)} className="accent-emerald-600" />
                <span>EoT (224/299 + shift)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={useEdgeMask} onChange={(e) => setUseEdgeMask(e.target.checked)} className="accent-emerald-600" />
                <span>Sobel edge mask</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={useDctLayer} onChange={(e) => setUseDctLayer(e.target.checked)} className="accent-emerald-600" />
                <span>8×8 2D DCT (2–5)</span>
              </label>
              <label className="flex items-center gap-2 cursor-pointer">
                <input type="checkbox" checked={useVitPatchLayer} onChange={(e) => setUseVitPatchLayer(e.target.checked)} className="accent-emerald-600" />
                <span>14×14 / 16×16 ViT</span>
              </label>
              <label className="col-span-2 flex items-center gap-2 cursor-pointer pt-1 border-t border-slate-200/70 dark:border-slate-800">
                <input type="checkbox" checked={embedCredit} onChange={(e) => setEmbedCredit(e.target.checked)} className="accent-emerald-600" />
                <span>Embed artist credit in PNG metadata (no visible watermark)</span>
              </label>
            </div>
          </div>

          <div className="space-y-3">
            <input
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Title"
              maxLength={100}
              className="w-full px-3.5 py-2.5 text-sm font-medium bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
            />
            <textarea
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              rows={3}
              placeholder="Say something about this piece..."
              className="w-full px-3.5 py-2.5 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500 resize-none"
            />
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <input
                type="text"
                value={tagsInput}
                onChange={(e) => setTagsInput(e.target.value)}
                placeholder="Tags (e.g. sketch, ink, portrait)"
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
              <input
                type="number"
                min="0"
                step="1"
                value={priceInput}
                onChange={(e) => setPriceInput(e.target.value)}
                placeholder="Optional tip / price ($ USD)"
                className="w-full px-3.5 py-2 text-sm bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
              />
            </div>
          </div>

          {error && (
            <div className="p-3 bg-rose-50 dark:bg-rose-950/30 border border-rose-200 dark:border-rose-900/50 rounded-xl flex items-center gap-2 text-xs text-rose-700 dark:text-rose-300">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          <div className="flex items-center justify-end gap-3 pt-1">
            <button
              type="submit"
              disabled={processing || !protectedResult || !title.trim()}
              className="px-6 py-2.5 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white text-sm font-semibold rounded-full transition-colors cursor-pointer whitespace-nowrap"
            >
              Publish post
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}
