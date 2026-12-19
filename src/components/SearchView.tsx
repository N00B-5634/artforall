/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState } from "react";
import { Search, ArrowLeft } from "lucide-react";
import { Artwork, ArtistProfile, UserSession } from "../types";
import ArtCard from "./ArtCard";

interface SearchViewProps {
  filteredArtworks: Artwork[];
  profiles: ArtistProfile[];
  searchTag: string;
  userSession: UserSession;
  handleSearch: (tag: string) => void;
  onViewArtist: (artistId: string) => void;
  onOpenAuthModal: () => void;
  onLike: (artId: string) => void;
  onRepost: (artId: string) => void;
  onBookmark: (artId: string) => void;
  onAddComment: (artId: string, text: string) => Promise<void> | void;
  onDeleteArtwork: (artId: string) => void;
}

export default function SearchView({
  filteredArtworks,
  profiles,
  searchTag,
  userSession,
  handleSearch,
  onViewArtist,
  onOpenAuthModal,
  onLike,
  onRepost,
  onBookmark,
  onAddComment,
  onDeleteArtwork
}: SearchViewProps) {
  const [inputVal, setInputVal] = useState(searchTag);

  const onSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    handleSearch(inputVal);
  };

  return (
    <div className="max-w-[680px] mx-auto space-y-5 animate-fade-in">
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={() => handleSearch("")}
          className="p-2 rounded-full text-slate-600 dark:text-slate-400 hover:bg-slate-200/70 dark:hover:bg-slate-800 transition-colors cursor-pointer"
          aria-label="Back to feed"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <form onSubmit={onSubmit} className="relative flex-1">
          <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="text"
            value={inputVal}
            onChange={(e) => setInputVal(e.target.value)}
            placeholder="Search art, artists, or tags"
            className="w-full pl-10 pr-4 py-2.5 text-sm bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-full text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-blue-500"
          />
        </form>
      </div>

      <div className="flex items-center justify-between px-1">
        <h1 className="font-display text-lg font-bold text-slate-900 dark:text-white">
          {searchTag ? `Results for "${searchTag}"` : "Explore art"}
        </h1>
        <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
          {filteredArtworks.length} {filteredArtworks.length === 1 ? "post" : "posts"}
        </span>
      </div>

      {filteredArtworks.length === 0 ? (
        <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">
            No artwork matched "{searchTag}"
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Try a different tag, title, or artist name.
          </p>
          <button
            type="button"
            onClick={() => handleSearch("")}
            className="px-4 py-2 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
          >
            Back to feed
          </button>
        </div>
      ) : (
        <div className="space-y-4">
          {filteredArtworks.map((art) => (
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
  );
}
