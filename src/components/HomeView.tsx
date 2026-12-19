/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useMemo } from "react";
import { Search, ShieldCheck, Plus, BadgeCheck, Compass, Heart, Globe } from "lucide-react";
import { Artwork, ArtistProfile, UserSession } from "../types";
import ArtCard from "./ArtCard";
import UserAvatar from "./UserAvatar";
import { useNavigate } from "react-router-dom";

interface HomeViewProps {
  artworks: Artwork[];
  remoteArtworks?: Artwork[];
  profiles: ArtistProfile[];
  popularTags: string[];
  userSession: UserSession;
  handleSearch: (tag: string) => void;
  onViewArtist: (artistId: string) => void;
  onOpenAuthModal: () => void;
  onLike: (artId: string) => void;
  onRepost: (artId: string) => void;
  onBookmark: (artId: string) => void;
  onAddComment: (artId: string, text: string) => Promise<void> | void;
  onDeleteArtwork: (artId: string) => void;
  onFollow: (artistId: string) => void;
}

type FeedTab = "forYou" | "following" | "popular" | "network";

export default function HomeView({
  artworks,
  remoteArtworks = [],
  profiles,
  popularTags,
  userSession,
  handleSearch,
  onViewArtist,
  onOpenAuthModal,
  onLike,
  onRepost,
  onBookmark,
  onAddComment,
  onDeleteArtwork,
  onFollow
}: HomeViewProps) {
  const [activeTab, setActiveTab] = useState<FeedTab>("forYou");
  const [searchInput, setSearchInput] = useState("");
  const navigate = useNavigate();

  const activeUserId = userSession.type !== "guest" ? userSession.artist.id : "";
  const activeProfile =
    userSession.type !== "guest"
      ? profiles.find((p) => p.id === userSession.artist.id) || userSession.artist
      : null;

  const followingIds = useMemo(
    () => new Set(activeProfile?.following || []),
    [activeProfile]
  );

  const feedArtworks = useMemo(() => {
    if (activeTab === "network") {
      return remoteArtworks;
    }
    if (activeTab === "following") {
      return artworks.filter((a) => followingIds.has(a.artistId) || a.artistId === activeUserId);
    }
    if (activeTab === "popular") {
      return [...artworks].sort((a, b) => {
        const scoreA = (a.likes?.length || 0) * 2 + (a.reposts?.length || 0) * 3 + (a.comments?.length || 0);
        const scoreB = (b.likes?.length || 0) * 2 + (b.reposts?.length || 0) * 3 + (b.comments?.length || 0);
        return scoreB - scoreA;
      });
    }
    return artworks;
  }, [artworks, remoteArtworks, activeTab, followingIds, activeUserId]);

  const suggestedArtists = useMemo(() => {
    return profiles
      .filter((p) => !p.isPrivate && p.id !== activeUserId)
      .slice(0, 5);
  }, [profiles, activeUserId]);

  const onSearchSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleSearch(searchInput);
  };

  return (
    <div className="grid grid-cols-1 lg:grid-cols-[minmax(0,680px)_300px] justify-center gap-8 animate-fade-in">
      {/* Main Social Feed Column */}
      <div className="space-y-4 min-w-0">
        {userSession.type === "guest" && (
          <div className="bg-slate-900 dark:bg-[#14171c] text-white border border-slate-800 rounded-2xl p-6 space-y-3">
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Share your art. Keep it yours.
            </h1>
            <p className="text-sm text-slate-300 leading-relaxed max-w-lg">
              A social home built for artists — with automatic lossless PNG conversion, metadata stripping, and multi-layer anti-AI shields inspired by Nightshade, Glaze, and Mist.
            </p>
            <div className="flex flex-wrap items-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-500 text-white text-sm font-semibold rounded-full transition-colors cursor-pointer"
              >
                Sign up free
              </button>
              <button
                type="button"
                onClick={() => navigate("/protect")}
                className="inline-flex items-center gap-1.5 px-4 py-2 bg-white/10 hover:bg-white/15 text-white text-sm font-semibold rounded-full transition-colors cursor-pointer"
              >
                <ShieldCheck className="w-4 h-4 text-emerald-400" />
                <span>Protect an image</span>
              </button>
            </div>
          </div>
        )}

        {/* Feed Switcher Tabs */}
        <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
          <div className="flex border-b border-slate-100 dark:border-slate-800">
            {(
              [
                { id: "forYou", label: "For You" },
                { id: "following", label: "Following" },
                { id: "popular", label: "Popular" },
                { id: "network", label: "Network" }
              ] as { id: FeedTab; label: string }[]
            ).map((tab) => (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex-1 py-3.5 text-sm font-semibold transition-colors relative cursor-pointer ${
                  activeTab === tab.id
                    ? "text-slate-900 dark:text-white"
                    : "text-slate-500 dark:text-slate-400 hover:bg-slate-50 dark:hover:bg-slate-800/40"
                }`}
              >
                {tab.label}
                {activeTab === tab.id && (
                  <span className="absolute bottom-0 left-1/2 -translate-x-1/2 w-12 h-0.5 bg-blue-600 rounded-full" />
                )}
              </button>
            ))}
          </div>

          {/* Quick Composer Bar */}
          <div className="p-4 flex items-center gap-3">
            <UserAvatar
              name={activeProfile?.name || "You"}
              avatarUrl={activeProfile?.avatarUrl}
              size="md"
            />
            <button
              type="button"
              onClick={() => (userSession.type === "guest" ? onOpenAuthModal() : navigate("/upload"))}
              className="flex-1 text-left px-4 py-2.5 rounded-full bg-slate-100 dark:bg-slate-900 text-sm text-slate-500 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
            >
              {userSession.type === "guest"
                ? "Sign in to share your art..."
                : "Share a new drawing or sketch..."}
            </button>
            <button
              type="button"
              onClick={() => navigate("/protect")}
              className="hidden sm:inline-flex items-center gap-1.5 px-3.5 py-2 rounded-full text-xs font-semibold text-emerald-700 dark:text-emerald-400 hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer shrink-0"
              title="Convert & protect an image as PNG"
            >
              <ShieldCheck className="w-4 h-4" />
              <span>Protect</span>
            </button>
          </div>
        </div>

        {/* Feed Stream */}
        {feedArtworks.length === 0 ? (
          <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-4">
            <div className="w-12 h-12 rounded-full bg-blue-600/10 text-blue-600 dark:text-blue-400 flex items-center justify-center mx-auto">
              {activeTab === "network" ? (
                <Globe className="w-6 h-6" />
              ) : (
                <Compass className="w-6 h-6" />
              )}
            </div>
            <div className="space-y-1.5 max-w-sm mx-auto">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                {activeTab === "network"
                  ? "Bring in art from the open web"
                  : activeTab === "following"
                    ? "Follow artists to fill this feed"
                    : "Your feed is waiting for art"}
              </h2>
              <p className="text-sm text-slate-600 dark:text-slate-400 leading-relaxed">
                {activeTab === "network"
                  ? "Connect a Mastodon, Pixelfed, or ArtForAll community to browse their public artwork right here."
                  : activeTab === "following"
                    ? "Switch to For You or follow creators on the right to see their latest posts."
                    : "Post your first piece with automatic PNG protection, or try our free local image protector."}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              {activeTab === "network" ? (
                <button
                  type="button"
                  onClick={() => navigate("/network")}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-full transition-colors cursor-pointer"
                >
                  <Globe className="w-4 h-4" />
                  <span>Connect communities</span>
                </button>
              ) : userSession.type === "guest" ? (
                <button
                  type="button"
                  onClick={onOpenAuthModal}
                  className="px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-full transition-colors cursor-pointer"
                >
                  Join ArtForAll
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => navigate("/upload")}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-full transition-colors cursor-pointer"
                >
                  <Plus className="w-4 h-4" />
                  <span>Post artwork</span>
                </button>
              )}
              {activeTab !== "network" && (
                <button
                  type="button"
                  onClick={() => navigate("/protect")}
                  className="inline-flex items-center gap-1.5 px-5 py-2.5 bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-sm font-semibold rounded-full transition-colors cursor-pointer"
                >
                  <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Protect an image</span>
                </button>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-4">
            {feedArtworks.map((art) => (
              <div key={art.id}>
                <ArtCard
                  art={art}
                  artist={profiles.find((p) => p.id === art.artistId)}
                  userSession={userSession}
                  onTagClick={handleSearch}
                  onViewArtist={onViewArtist}
                  onLike={onLike}
                  onRepost={onRepost}
                  onBookmark={onBookmark}
                  onAddComment={onAddComment}
                  onDeleteArtwork={onDeleteArtwork}
                  onOpenAuthModal={onOpenAuthModal}
                />
              </div>
            ))}
          </div>
        )}
      </div>

      {/* Right Discovery Sidebar */}
      <aside className="hidden lg:block space-y-5 sticky top-20 self-start">
        {/* Search */}
        <form onSubmit={onSearchSubmit} className="relative">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={searchInput}
            onChange={(e) => setSearchInput(e.target.value)}
            placeholder="Search art, artists, or tags"
            className="w-full pl-10 pr-4 py-2.5 text-sm bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-full text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
          />
        </form>

        {/* Image Protection Callout */}
        <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <ShieldCheck className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <h3 className="font-display text-sm font-bold">Protect before you post</h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Turn any image into a clean PNG with Nightshade, Glaze, and Mist-style protective layers right in your browser.
          </p>
          <button
            type="button"
            onClick={() => navigate("/protect")}
            className="w-full py-2 text-xs font-semibold rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90 transition-opacity cursor-pointer"
          >
            Open Protect tool
          </button>
        </div>

        {/* Trending Tags */}
        {popularTags.length > 0 && (
          <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Trending tags
            </h3>
            <div className="flex flex-wrap gap-x-3 gap-y-2">
              {popularTags.map((tag) => (
                <button
                  key={tag}
                  type="button"
                  onClick={() => handleSearch(tag)}
                  className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                >
                  #{tag}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Who to Follow */}
        {suggestedArtists.length > 0 && (
          <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-3">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              Artists to follow
            </h3>
            <div className="space-y-3">
              {suggestedArtists.map((artist) => {
                const isFollowing = Boolean(activeUserId && artist.followers?.includes(activeUserId));
                return (
                  <div key={artist.id} className="flex items-center justify-between gap-2.5">
                    <button
                      type="button"
                      onClick={() => onViewArtist(artist.id)}
                      className="flex items-center gap-2.5 min-w-0 text-left cursor-pointer"
                    >
                      <UserAvatar name={artist.name} avatarUrl={artist.avatarUrl} size="sm" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="text-xs font-semibold text-slate-900 dark:text-white truncate">
                            {artist.name}
                          </span>
                          {artist.verified && <BadgeCheck className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                        </div>
                        <span className="text-[11px] text-slate-500 truncate block">
                          @{artist.handle || artist.name.toLowerCase().replace(/[^a-z0-9]+/g, "")}
                        </span>
                      </div>
                    </button>
                    <button
                      type="button"
                      onClick={() => (userSession.type === "guest" ? onOpenAuthModal() : onFollow(artist.id))}
                      className={`px-3 py-1 rounded-full text-[11px] font-semibold shrink-0 transition-colors cursor-pointer ${
                        isFollowing
                          ? "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                          : "bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90"
                      }`}
                    >
                      {isFollowing ? "Following" : "Follow"}
                    </button>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Support ArtForAll Card */}
        <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 space-y-2.5">
          <div className="flex items-center gap-2 text-slate-900 dark:text-white">
            <Heart className="w-4 h-4 text-rose-500 shrink-0" />
            <h3 className="font-display text-sm font-bold">Support ArtForAll</h3>
          </div>
          <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
            Open source and ad-free. Donations fund stronger anti-AI shields and free hosting for artists.
          </p>
          <button
            type="button"
            onClick={() => navigate("/donate")}
            className="w-full py-2 text-xs font-semibold rounded-full bg-rose-600 hover:bg-rose-700 text-white transition-colors cursor-pointer"
          >
            See donation packages
          </button>
        </div>

        {/* Quiet Footer */}
        <div className="px-2 flex flex-wrap gap-x-2.5 gap-y-1 text-[11px] text-slate-500 dark:text-slate-500">
          <button type="button" onClick={() => navigate("/developers")} className="hover:underline cursor-pointer">
            Developers (Open Source)
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => navigate("/changelog")} className="hover:underline cursor-pointer">
            Updates
          </button>
          <span aria-hidden="true">·</span>
          <button type="button" onClick={() => navigate("/donate")} className="hover:underline cursor-pointer">
            Donate
          </button>
          <p className="w-full pt-1">© 2026 ArtForAll</p>
        </div>
      </aside>
    </div>
  );
}
