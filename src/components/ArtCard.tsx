/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import {
  Heart,
  Repeat2,
  MessageCircle,
  Bookmark,
  Share2,
  BadgeCheck,
  ShieldCheck,
  Trash2,
  Send,
  X,
  ExternalLink,
  Copy,
  Check,
  Sparkles
} from "lucide-react";
import { Artwork, ArtistProfile, UserSession } from "../types";
import UserAvatar from "./UserAvatar";

interface ArtCardProps {
  art: Artwork;
  artist?: ArtistProfile;
  userSession: UserSession;
  onTagClick: (tag: string) => void;
  onViewArtist: (artistId: string) => void;
  onLike: (artId: string) => void;
  onRepost: (artId: string) => void;
  onBookmark: (artId: string) => void;
  onAddComment: (artId: string, text: string) => Promise<void> | void;
  onDeleteArtwork?: (artId: string) => void;
  onOpenAuthModal: () => void;
}

function formatRelativeDate(dateStr: string): string {
  const parsed = new Date(dateStr);
  if (Number.isNaN(parsed.getTime())) return dateStr;
  const diffMs = Date.now() - parsed.getTime();
  const mins = Math.floor(diffMs / 60000);
  if (mins < 1) return "Just now";
  if (mins < 60) return `${mins}m`;
  const hrs = Math.floor(mins / 60);
  if (hrs < 24) return `${hrs}h`;
  const days = Math.floor(hrs / 24);
  if (days < 7) return `${days}d`;
  return parsed.toLocaleDateString("en-US", { month: "short", day: "numeric" });
}

export default function ArtCard({
  art,
  artist,
  userSession,
  onTagClick,
  onViewArtist,
  onLike,
  onRepost,
  onBookmark,
  onAddComment,
  onDeleteArtwork,
  onOpenAuthModal
}: ArtCardProps) {
  const [showComments, setShowComments] = useState(false);
  const [commentText, setCommentText] = useState("");
  const [submittingComment, setSubmittingComment] = useState(false);
  const [showLightbox, setShowLightbox] = useState(false);
  const [showSupportModal, setShowSupportModal] = useState(false);
  const [showProtectionInfo, setShowProtectionInfo] = useState(false);
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const activeUserId = userSession.type !== "guest" ? userSession.artist.id : "";
  const isOwner = activeUserId === art.artistId || userSession.type === "admin";

  const likes = art.likes || [];
  const reposts = art.reposts || [];
  const bookmarks = art.bookmarks || [];
  const comments = art.comments || [];

  const isLiked = Boolean(activeUserId && likes.includes(activeUserId));
  const isReposted = Boolean(activeUserId && reposts.includes(activeUserId));
  const isBookmarked = Boolean(activeUserId && bookmarks.includes(activeUserId));

  const rawHandle =
    art.artistHandle ||
    artist?.handle ||
    (art.artistName || "artist").toLowerCase().replace(/[^a-z0-9]+/g, "");
  const displayHandle = rawHandle.replace(/^@/, "");
  const safeRemoteUrl =
    art.isRemote && art.remoteUrl && art.remoteUrl.startsWith("https://")
      ? art.remoteUrl
      : undefined;

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => setNotice(null), 2400);
  };

  const requireAuthOrRun = (fn: () => void) => {
    if (userSession.type === "guest") {
      onOpenAuthModal();
      return;
    }
    fn();
  };

  const handleShare = () => {
    const shareUrl =
      safeRemoteUrl || `${window.location.origin}/artists/${encodeURIComponent(art.artistId)}`;
    navigator.clipboard?.writeText(shareUrl).catch(() => {});
    showNotice(safeRemoteUrl ? "Original post link copied" : "Artist link copied");
  };

  const handleCommentSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!commentText.trim()) return;
    if (userSession.type === "guest") {
      onOpenAuthModal();
      return;
    }
    setSubmittingComment(true);
    try {
      await onAddComment(art.id, commentText.trim());
      setCommentText("");
    } finally {
      setSubmittingComment(false);
    }
  };

  const copyText = (val: string, key: string) => {
    navigator.clipboard?.writeText(val).catch(() => {});
    setCopiedKey(key);
    setTimeout(() => setCopiedKey(null), 1800);
  };

  const supportLinks = artist?.supportLinks;
  const hasSupportOptions = Boolean(
    art.price > 0 ||
      art.monetaryAddress ||
      supportLinks?.kofi ||
      supportLinks?.paypalMe ||
      supportLinks?.stripeLink ||
      supportLinks?.patreon ||
      supportLinks?.buymeacoffee ||
      supportLinks?.customUrl ||
      artist?.cryptoWallets?.xmr ||
      artist?.cryptoWallets?.btc ||
      artist?.cryptoWallets?.eth
  );

  return (
    <article
      className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden transition-colors"
      id={`art-card-${art.id}`}
    >
      {/* Post Header */}
      <div className="px-4 pt-4 pb-2.5 flex items-start justify-between gap-3">
        {art.isRemote && safeRemoteUrl ? (
          <a
            href={safeRemoteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-3 text-left min-w-0 group"
          >
            <UserAvatar
              name={art.artistName}
              avatarUrl={art.remoteAvatarUrl}
              size="md"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-semibold text-sm text-slate-900 dark:text-white group-hover:underline truncate">
                  {art.artistName}
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  @{displayHandle}
                </span>
                <span className="text-xs text-slate-400" aria-hidden="true">
                  ·
                </span>
                <time className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {formatRelativeDate(art.createdAt)}
                </time>
              </div>
              {art.remoteDomain && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5 truncate">
                  From {art.remoteDomain}
                </p>
              )}
            </div>
          </a>
        ) : (
          <button
            type="button"
            onClick={() => onViewArtist(art.artistId)}
            className="flex items-center gap-3 text-left min-w-0 cursor-pointer group"
          >
            <UserAvatar
              name={artist?.name || art.artistName}
              avatarUrl={art.remoteAvatarUrl || artist?.avatarUrl}
              size="md"
            />
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="font-semibold text-sm text-slate-900 dark:text-white group-hover:underline truncate">
                  {artist?.name || art.artistName}
                </span>
                {artist?.verified && (
                  <BadgeCheck className="w-4 h-4 text-blue-600 shrink-0" />
                )}
                <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
                  @{displayHandle}
                </span>
                <span className="text-xs text-slate-400" aria-hidden="true">
                  ·
                </span>
                <time className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {formatRelativeDate(art.createdAt)}
                </time>
              </div>
              {art.featured && (
                <span className="inline-flex items-center gap-1 text-[11px] font-medium text-amber-600 dark:text-amber-400 mt-0.5">
                  <Sparkles className="w-3 h-3" />
                  Featured work
                </span>
              )}
            </div>
          </button>
        )}

        <div className="flex items-center gap-1 shrink-0 relative">
          {art.protection?.convertedToPng && (
            <button
              type="button"
              onClick={() => setShowProtectionInfo((v) => !v)}
              className="p-1.5 rounded-full text-emerald-600 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer"
              title="Protected PNG"
              aria-label="View image protection details"
            >
              <ShieldCheck className="w-4 h-4" />
            </button>
          )}
          {!art.isRemote && isOwner && onDeleteArtwork && (
            <button
              type="button"
              onClick={() => onDeleteArtwork(art.id)}
              className="p-1.5 rounded-full text-slate-400 hover:text-rose-600 hover:bg-rose-50 dark:hover:bg-rose-950/30 transition-colors cursor-pointer"
              title="Delete post"
              aria-label="Delete post"
            >
              <Trash2 className="w-4 h-4" />
            </button>
          )}

          {showProtectionInfo && art.protection && (
            <div className="absolute right-0 top-full mt-1.5 w-60 bg-white dark:bg-[#1a1f26] border border-slate-200 dark:border-slate-700 rounded-xl shadow-lg p-3 z-30 text-xs space-y-1.5">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-slate-900 dark:text-white">Protected PNG</span>
                <button
                  type="button"
                  onClick={() => setShowProtectionInfo(false)}
                  className="text-slate-400 hover:text-slate-600 cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
              <p className="text-slate-600 dark:text-slate-400 leading-relaxed">
                Converted to lossless PNG with metadata removed and{" "}
                <span className="capitalize font-medium text-slate-800 dark:text-slate-200">
                  {art.protection.strength}
                </span>{" "}
                anti-AI protection
                {typeof art.protection.protectionScore === "number"
                  ? ` (${art.protection.protectionScore}/100).`
                  : "."}
              </p>
              {art.protection.layers && art.protection.layers.length > 0 && (
                <ul className="text-[11px] text-slate-500 dark:text-slate-400 list-disc pl-4 space-y-0.5">
                  {art.protection.layers.slice(0, 5).map((layer, idx) => (
                    <li key={idx}>{layer}</li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Caption & Title */}
      <div className="px-4 pb-3 space-y-1">
        <h3 className="font-display text-[15px] font-bold text-slate-900 dark:text-white leading-snug">
          {art.title}
        </h3>
        {art.description && (
          <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed whitespace-pre-wrap">
            {art.description}
          </p>
        )}
        {art.tags && art.tags.length > 0 && (
          <div className="flex flex-wrap gap-x-2.5 gap-y-1 pt-1">
            {art.tags.map((tag, i) => (
              <button
                key={i}
                type="button"
                onClick={() => onTagClick(tag)}
                className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
              >
                #{tag}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Full-Width Artwork Image */}
      <div
        className="relative bg-slate-100 dark:bg-slate-950 select-none overflow-hidden"
        onContextMenu={(e) => {
          e.preventDefault();
          showNotice(`Saved artwork by @${displayHandle} is protected`);
        }}
      >
        <img
          src={art.imageUrl}
          alt={art.title}
          referrerPolicy="no-referrer"
          draggable={false}
          onClick={() => setShowLightbox(true)}
          className="w-full max-h-[560px] object-contain mx-auto block cursor-zoom-in"
        />

        {notice && (
          <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-slate-900/90 text-white text-xs font-medium px-3.5 py-1.5 rounded-full shadow-lg pointer-events-none">
            {notice}
          </div>
        )}
      </div>

      {/* Social Action Bar */}
      <div className="px-3 py-2 flex items-center justify-between border-t border-slate-100 dark:border-slate-800/80">
        {art.isRemote ? (
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              <Share2 className="w-4 h-4" />
              <span>Copy link</span>
            </button>
          </div>
        ) : (
          <div className="flex items-center gap-1 sm:gap-2">
            <button
              type="button"
              onClick={() => requireAuthOrRun(() => onLike(art.id))}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                isLiked
                  ? "text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/30"
                  : "text-slate-600 dark:text-slate-400 hover:text-rose-600 hover:bg-rose-50/70 dark:hover:bg-rose-950/20"
              }`}
              aria-label="Like"
            >
              <Heart className={`w-4 h-4 ${isLiked ? "fill-current" : ""}`} />
              <span className="tabular-nums">{likes.length > 0 ? likes.length : ""}</span>
            </button>

            <button
              type="button"
              onClick={() => requireAuthOrRun(() => onRepost(art.id))}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                isReposted
                  ? "text-emerald-600 dark:text-emerald-400 bg-emerald-50 dark:bg-emerald-950/30"
                  : "text-slate-600 dark:text-slate-400 hover:text-emerald-600 hover:bg-emerald-50/70 dark:hover:bg-emerald-950/20"
              }`}
              aria-label="Repost"
            >
              <Repeat2 className="w-4 h-4" />
              <span className="tabular-nums">{reposts.length > 0 ? reposts.length : ""}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowComments((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                showComments
                  ? "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/30"
                  : "text-slate-600 dark:text-slate-400 hover:text-blue-600 hover:bg-blue-50/70 dark:hover:bg-blue-950/20"
              }`}
              aria-label="Comments"
            >
              <MessageCircle className="w-4 h-4" />
              <span className="tabular-nums">{comments.length > 0 ? comments.length : ""}</span>
            </button>

            <button
              type="button"
              onClick={() => requireAuthOrRun(() => onBookmark(art.id))}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-xs font-medium transition-colors cursor-pointer ${
                isBookmarked
                  ? "text-blue-600 dark:text-blue-400 bg-blue-50 dark:bg-blue-950/30"
                  : "text-slate-600 dark:text-slate-400 hover:text-blue-600 hover:bg-blue-50/70 dark:hover:bg-blue-950/20"
              }`}
              aria-label="Bookmark"
            >
              <Bookmark className={`w-4 h-4 ${isBookmarked ? "fill-current" : ""}`} />
            </button>

            <button
              type="button"
              onClick={handleShare}
              className="inline-flex items-center p-1.5 rounded-full text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
              aria-label="Share"
            >
              <Share2 className="w-4 h-4" />
            </button>
          </div>
        )}

        {art.isRemote && safeRemoteUrl ? (
          <a
            href={safeRemoteUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors whitespace-nowrap"
          >
            <span>Original</span>
            <ExternalLink className="w-3 h-3 text-slate-400" />
          </a>
        ) : (
          hasSupportOptions && (
            <button
              type="button"
              onClick={() => setShowSupportModal(true)}
              className="px-3 py-1.5 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 rounded-full transition-colors cursor-pointer whitespace-nowrap"
            >
              {art.price > 0 ? `Support · $${art.price.toFixed(0)}` : "Tip artist"}
            </button>
          )
        )}
      </div>

      {/* Expandable Comments / Replies */}
      {!art.isRemote && showComments && (
        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-slate-50/60 dark:bg-[#0f1317] space-y-3">
          {comments.length === 0 ? (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              No replies yet. Be the first to say something kind.
            </p>
          ) : (
            <div className="space-y-2.5 max-h-60 overflow-y-auto pr-1">
              {comments.map((c) => (
                <div key={c.id} className="flex items-start gap-2.5 text-xs">
                  <UserAvatar name={c.authorName} size="sm" />
                  <div className="min-w-0 flex-1 bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-xl px-3 py-2">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-semibold text-slate-900 dark:text-white">{c.authorName}</span>
                      <span className="text-slate-400">@{c.authorHandle}</span>
                      <span className="text-slate-400" aria-hidden="true">·</span>
                      <span className="text-slate-400 tabular-nums">{formatRelativeDate(c.createdAt)}</span>
                    </div>
                    <p className="text-slate-700 dark:text-slate-300 mt-0.5 leading-relaxed">{c.text}</p>
                  </div>
                </div>
              ))}
            </div>
          )}

          <form onSubmit={handleCommentSubmit} className="flex items-center gap-2 pt-1">
            <input
              type="text"
              value={commentText}
              onChange={(e) => setCommentText(e.target.value)}
              maxLength={500}
              placeholder={userSession.type === "guest" ? "Sign in to reply..." : "Write a reply..."}
              className="flex-1 bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-700 rounded-full px-3.5 py-2 text-xs text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
            />
            <button
              type="submit"
              disabled={submittingComment || !commentText.trim()}
              className="p-2 bg-blue-600 hover:bg-blue-700 disabled:opacity-40 text-white rounded-full transition-colors cursor-pointer shrink-0"
              aria-label="Send reply"
            >
              <Send className="w-3.5 h-3.5" />
            </button>
          </form>
        </div>
      )}

      {/* Lightbox Modal */}
      {showLightbox && (
        <div
          className="fixed inset-0 z-[150] bg-black/90 flex items-center justify-center p-4"
          onClick={() => setShowLightbox(false)}
        >
          <button
            type="button"
            onClick={() => setShowLightbox(false)}
            className="absolute top-4 right-4 p-2 rounded-full bg-white/10 hover:bg-white/20 text-white cursor-pointer"
            aria-label="Close viewer"
          >
            <X className="w-5 h-5" />
          </button>
          <div
            className="max-w-5xl max-h-[90vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
            onContextMenu={(e) => {
              e.preventDefault();
              showNotice(`Artwork by @${displayHandle} is protected`);
            }}
          >
            <img
              src={art.imageUrl}
              alt={art.title}
              draggable={false}
              className="max-h-[80vh] max-w-full object-contain rounded-lg"
            />
            <p className="text-xs text-white/80">
              {art.title} · by @{displayHandle}
            </p>
          </div>
        </div>
      )}

      {/* Support / Tip Modal */}
      {showSupportModal && (
        <div
          className="fixed inset-0 z-[150] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in"
          onClick={() => setShowSupportModal(false)}
        >
          <div
            className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl max-w-sm w-full p-5 space-y-4 shadow-xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between">
              <div>
                <h4 className="font-display font-bold text-base text-slate-900 dark:text-white">
                  Support {artist?.name || art.artistName}
                </h4>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  100% goes straight to the artist.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setShowSupportModal(false)}
                className="text-slate-400 hover:text-slate-600 cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              {supportLinks?.kofi && (
                <a
                  href={supportLinks.kofi}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white transition-colors"
                >
                  <span>Ko-fi</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                </a>
              )}
              {supportLinks?.paypalMe && (
                <a
                  href={supportLinks.paypalMe}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white transition-colors"
                >
                  <span>PayPal.Me</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                </a>
              )}
              {supportLinks?.stripeLink && (
                <a
                  href={supportLinks.stripeLink}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white transition-colors"
                >
                  <span>Card / Stripe</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                </a>
              )}
              {supportLinks?.patreon && (
                <a
                  href={supportLinks.patreon}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white transition-colors"
                >
                  <span>Patreon</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                </a>
              )}
              {supportLinks?.buymeacoffee && (
                <a
                  href={supportLinks.buymeacoffee}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white transition-colors"
                >
                  <span>Buy Me a Coffee</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                </a>
              )}
              {supportLinks?.customUrl && (
                <a
                  href={supportLinks.customUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex items-center justify-between px-3.5 py-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-medium text-slate-900 dark:text-white transition-colors"
                >
                  <span>{supportLinks.customLabel || "Support Link"}</span>
                  <ExternalLink className="w-3.5 h-3.5 text-slate-400" />
                </a>
              )}

              {(artist?.cryptoWallets?.xmr || art.monetaryAddress) && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-500">Direct tip address</span>
                    <button
                      type="button"
                      onClick={() => copyText(artist?.cryptoWallets?.xmr || art.monetaryAddress, "addr")}
                      className="text-xs text-blue-600 dark:text-blue-400 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === "addr" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedKey === "addr" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <p className="text-[11px] font-mono break-all text-slate-700 dark:text-slate-300">
                    {artist?.cryptoWallets?.xmr || art.monetaryAddress}
                  </p>
                </div>
              )}

              {artist?.cryptoWallets?.btc && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-900 space-y-1">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-medium text-slate-500">Bitcoin (BTC)</span>
                    <button
                      type="button"
                      onClick={() => copyText(artist.cryptoWallets!.btc!, "btc")}
                      className="text-xs text-blue-600 dark:text-blue-400 inline-flex items-center gap-1 cursor-pointer"
                    >
                      {copiedKey === "btc" ? <Check className="w-3 h-3" /> : <Copy className="w-3 h-3" />}
                      {copiedKey === "btc" ? "Copied" : "Copy"}
                    </button>
                  </div>
                  <p className="text-[11px] font-mono break-all text-slate-700 dark:text-slate-300">
                    {artist.cryptoWallets.btc}
                  </p>
                </div>
              )}
            </div>
          </div>
        </div>
      )}
    </article>
  );
}
