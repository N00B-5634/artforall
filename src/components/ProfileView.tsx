/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { BadgeCheck, Calendar, Lock, Grid, List, ExternalLink, Edit3, Check, X } from "lucide-react";
import { Artwork, ArtistProfile, UserSession } from "../types";
import UserAvatar from "./UserAvatar";
import ArtCard from "./ArtCard";

interface ProfileViewProps {
  profiles: ArtistProfile[];
  artworks: Artwork[];
  selectedArtistId: string;
  setSelectedArtistId: (id: string) => void;
  userSession: UserSession;
  onUpdateProfile: (updated: ArtistProfile) => void;
  onFollow: (artistId: string) => void;
  onOpenAuthModal: () => void;
  onLike: (artId: string) => void;
  onRepost: (artId: string) => void;
  onBookmark: (artId: string) => void;
  onAddComment: (artId: string, text: string) => Promise<void> | void;
  onDeleteArtwork: (artId: string) => void;
  onSearch: (tag: string) => void;
}

export default function ProfileView({
  profiles,
  artworks,
  selectedArtistId,
  setSelectedArtistId,
  userSession,
  onUpdateProfile,
  onFollow,
  onOpenAuthModal,
  onLike,
  onRepost,
  onBookmark,
  onAddComment,
  onDeleteArtwork,
  onSearch
}: ProfileViewProps) {
  const { id: routeId } = useParams();
  const navigate = useNavigate();
  const [viewMode, setViewMode] = useState<"feed" | "grid">("feed");
  const [editing, setEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editBio, setEditBio] = useState("");

  useEffect(() => {
    if (routeId) {
      setSelectedArtistId(routeId);
    }
  }, [routeId, setSelectedArtistId]);

  const activeUserId = userSession.type !== "guest" ? userSession.artist.id : "";
  const isDirectoryMode = !routeId && profiles.length > 0;

  const visibleProfiles = profiles.filter((p) => {
    if (!p.isPrivate) return true;
    if (userSession.type === "admin") return true;
    return activeUserId === p.id;
  });

  const targetProfile =
    (routeId && profiles.find((p) => p.id === routeId)) ||
    profiles.find((p) => p.id === selectedArtistId) ||
    visibleProfiles[0] ||
    null;

  if (isDirectoryMode) {
    return (
      <div className="max-w-4xl mx-auto space-y-6 animate-fade-in">
        <div className="space-y-1">
          <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
            Artists
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-400">
            Discover illustrators, painters, and designers sharing protected art.
          </p>
        </div>

        {visibleProfiles.length === 0 ? (
          <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-3">
            <p className="text-sm font-semibold text-slate-900 dark:text-white">
              No artists have joined yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Be the first creator to claim your profile on ArtForAll.
            </p>
            {userSession.type === "guest" && (
              <button
                type="button"
                onClick={onOpenAuthModal}
                className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-full cursor-pointer"
              >
                Create account
              </button>
            )}
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {visibleProfiles.map((artist) => {
              const postCount = artworks.filter((a) => a.artistId === artist.id).length;
              const isFollowing = Boolean(activeUserId && artist.followers?.includes(activeUserId));
              const isSelf = activeUserId === artist.id;
              return (
                <div
                  key={artist.id}
                  className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-4 flex flex-col gap-3"
                >
                  <div className="flex items-start justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => navigate(`/artists/${artist.id}`)}
                      className="flex items-center gap-3 text-left min-w-0 cursor-pointer"
                    >
                      <UserAvatar name={artist.name} avatarUrl={artist.avatarUrl} size="md" />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1">
                          <span className="font-semibold text-sm text-slate-900 dark:text-white truncate">
                            {artist.name}
                          </span>
                          {artist.verified && <BadgeCheck className="w-4 h-4 text-blue-600 shrink-0" />}
                        </div>
                        <span className="text-xs text-slate-500 truncate block">
                          @{artist.handle || artist.name.toLowerCase().replace(/[^a-z0-9]+/g, "")}
                        </span>
                      </div>
                    </button>
                    {!isSelf && (
                      <button
                        type="button"
                        onClick={() => (userSession.type === "guest" ? onOpenAuthModal() : onFollow(artist.id))}
                        className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 cursor-pointer transition-colors ${
                          isFollowing
                            ? "bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200"
                            : "bg-slate-900 dark:bg-white text-white dark:text-slate-900 hover:opacity-90"
                        }`}
                      >
                        {isFollowing ? "Following" : "Follow"}
                      </button>
                    )}
                  </div>
                  <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2 leading-relaxed">
                    {artist.bio || "Sharing art on ArtForAll."}
                  </p>
                  <div className="mt-auto flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums pt-1 border-t border-slate-100 dark:border-slate-800">
                    <span>{postCount} {postCount === 1 ? "post" : "posts"}</span>
                    <span aria-hidden="true">·</span>
                    <span>{artist.followers?.length || 0} followers</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    );
  }

  if (!targetProfile) {
    return (
      <div className="max-w-md mx-auto text-center py-16 bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-8 space-y-3">
        <p className="text-sm font-semibold text-slate-900 dark:text-white">Artist not found</p>
        <button
          type="button"
          onClick={() => navigate("/artists")}
          className="px-4 py-2 rounded-full bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold cursor-pointer"
        >
          Browse artists
        </button>
      </div>
    );
  }

  const isSelf = activeUserId === targetProfile.id;
  const canEdit = isSelf || userSession.type === "admin";
  const isPrivateHidden = targetProfile.isPrivate && !canEdit;
  const isFollowing = Boolean(activeUserId && targetProfile.followers?.includes(activeUserId));
  const artistArtworks = artworks.filter((a) => a.artistId === targetProfile.id);
  const handle =
    targetProfile.handle || targetProfile.name.toLowerCase().replace(/[^a-z0-9]+/g, "");

  const startEdit = () => {
    setEditName(targetProfile.name);
    setEditBio(targetProfile.bio || "");
    setEditing(true);
  };

  const saveEdit = () => {
    if (!editName.trim()) return;
    onUpdateProfile({ ...targetProfile, name: editName.trim(), bio: editBio.trim() });
    setEditing(false);
  };

  return (
    <div className="max-w-[720px] mx-auto space-y-5 animate-fade-in">
      {/* Profile Header Card */}
      <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl overflow-hidden">
        <div className="h-28 bg-gradient-to-r from-blue-600/20 via-sky-500/15 to-rose-500/15 dark:from-blue-900/35 dark:via-sky-900/25 dark:to-rose-900/25" />
        <div className="px-5 pb-5">
          <div className="flex items-end justify-between -mt-10 mb-3 gap-3">
            <div className="ring-4 ring-white dark:ring-[#14171c] rounded-full">
              <UserAvatar name={targetProfile.name} avatarUrl={targetProfile.avatarUrl} size="xl" />
            </div>

            {isSelf ? (
              <button
                type="button"
                onClick={startEdit}
                className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-full border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-900 dark:text-white hover:bg-slate-50 dark:hover:bg-slate-800 cursor-pointer"
              >
                <Edit3 className="w-3.5 h-3.5" />
                <span>Edit profile</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => (userSession.type === "guest" ? onOpenAuthModal() : onFollow(targetProfile.id))}
                className={`px-5 py-1.5 rounded-full text-xs font-semibold cursor-pointer transition-colors ${
                  isFollowing
                    ? "bg-slate-100 dark:bg-slate-800 text-slate-900 dark:text-white"
                    : "bg-blue-600 hover:bg-blue-700 text-white"
                }`}
              >
                {isFollowing ? "Following" : "Follow"}
              </button>
            )}
          </div>

          {editing ? (
            <div className="space-y-3 pt-1">
              <input
                type="text"
                value={editName}
                onChange={(e) => setEditName(e.target.value)}
                className="w-full px-3 py-2 text-sm font-semibold bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500"
              />
              <textarea
                rows={3}
                value={editBio}
                onChange={(e) => setEditBio(e.target.value)}
                className="w-full px-3 py-2 text-sm bg-slate-50 dark:bg-slate-900 border border-slate-300 dark:border-slate-700 rounded-xl text-slate-900 dark:text-white focus:outline-none focus:border-blue-500 resize-none"
              />
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={saveEdit}
                  className="inline-flex items-center gap-1 px-4 py-1.5 bg-blue-600 text-white text-xs font-semibold rounded-full cursor-pointer"
                >
                  <Check className="w-3.5 h-3.5" />
                  Save
                </button>
                <button
                  type="button"
                  onClick={() => setEditing(false)}
                  className="inline-flex items-center gap-1 px-4 py-1.5 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-xs font-semibold rounded-full cursor-pointer"
                >
                  <X className="w-3.5 h-3.5" />
                  Cancel
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div>
                <div className="flex items-center gap-1.5">
                  <h1 className="font-display text-xl font-bold text-slate-900 dark:text-white">
                    {targetProfile.name}
                  </h1>
                  {targetProfile.verified && <BadgeCheck className="w-5 h-5 text-blue-600 shrink-0" />}
                  {targetProfile.isPrivate && <Lock className="w-4 h-4 text-slate-400 shrink-0" />}
                </div>
                <p className="text-sm text-slate-500 dark:text-slate-400">@{handle}</p>
              </div>

              {targetProfile.bio && (
                <p className="text-sm text-slate-700 dark:text-slate-300 leading-relaxed max-w-xl">
                  {targetProfile.bio}
                </p>
              )}

              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums pt-1">
                <span>
                  <strong className="text-slate-900 dark:text-white">{targetProfile.followers?.length || 0}</strong> followers
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-900 dark:text-white">{targetProfile.following?.length || 0}</strong> following
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  <strong className="text-slate-900 dark:text-white">{artistArtworks.length}</strong> posts
                </span>
                <span aria-hidden="true">·</span>
                <span className="inline-flex items-center gap-1">
                  <Calendar className="w-3.5 h-3.5" />
                  Joined {targetProfile.joinedDate}
                </span>
              </div>

              {/* Support Links */}
              {(targetProfile.supportLinks?.kofi ||
                targetProfile.supportLinks?.paypalMe ||
                targetProfile.supportLinks?.patreon ||
                targetProfile.supportLinks?.customUrl) && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 pt-2 text-xs">
                  {targetProfile.supportLinks.kofi && (
                    <a href={targetProfile.supportLinks.kofi} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1">
                      Ko-fi <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {targetProfile.supportLinks.paypalMe && (
                    <a href={targetProfile.supportLinks.paypalMe} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1">
                      PayPal <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {targetProfile.supportLinks.patreon && (
                    <a href={targetProfile.supportLinks.patreon} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1">
                      Patreon <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                  {targetProfile.supportLinks.customUrl && (
                    <a href={targetProfile.supportLinks.customUrl} target="_blank" rel="noopener noreferrer" className="text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1">
                      {targetProfile.supportLinks.customLabel || "Website"} <ExternalLink className="w-3 h-3" />
                    </a>
                  )}
                </div>
              )}
            </div>
          )}
        </div>

        {/* View Mode Bar */}
        {!isPrivateHidden && (
          <div className="flex border-t border-slate-100 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setViewMode("feed")}
              className={`flex-1 py-2.5 text-xs font-semibold inline-flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                viewMode === "feed"
                  ? "border-blue-600 text-slate-900 dark:text-white"
                  : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <List className="w-3.5 h-3.5" />
              <span>Posts</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode("grid")}
              className={`flex-1 py-2.5 text-xs font-semibold inline-flex items-center justify-center gap-1.5 border-b-2 transition-colors cursor-pointer ${
                viewMode === "grid"
                  ? "border-blue-600 text-slate-900 dark:text-white"
                  : "border-transparent text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              <Grid className="w-3.5 h-3.5" />
              <span>Gallery</span>
            </button>
          </div>
        )}
      </div>

      {/* Posts */}
      {isPrivateHidden ? (
        <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <Lock className="w-6 h-6 text-slate-400 mx-auto" />
          <p className="text-sm font-semibold text-slate-900 dark:text-white">This account is private</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Only this artist and platform admins can view their posts.
          </p>
        </div>
      ) : artistArtworks.length === 0 ? (
        <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-10 text-center space-y-2">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">No posts yet</p>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {isSelf ? "Share your first protected PNG to build your gallery." : "Check back soon for new artwork."}
          </p>
        </div>
      ) : viewMode === "grid" ? (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {artistArtworks.map((art) => (
            <button
              key={art.id}
              type="button"
              onClick={() => setViewMode("feed")}
              className="aspect-square rounded-xl overflow-hidden bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 cursor-pointer group"
            >
              <img
                src={art.imageUrl}
                alt={art.title}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-300"
              />
            </button>
          ))}
        </div>
      ) : (
        <div className="space-y-4">
          {artistArtworks.map((art) => (
            <div key={art.id}>
              <ArtCard
                art={art}
                artist={targetProfile}
                userSession={userSession}
                onTagClick={onSearch}
                onViewArtist={(artistId) => navigate(`/artists/${artistId}`)}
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
