/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useMemo } from "react";
import {
  BrowserRouter,
  Routes,
  Route,
  useNavigate,
  useLocation,
  useSearchParams,
  Navigate
} from "react-router-dom";
import {
  Artwork,
  ArtistProfile,
  PlatformConfig,
  UserSession,
  ChangelogEntry,
  DatabaseStats
} from "./types";
import {
  INITIAL_ARTWORKS,
  INITIAL_PROFILES,
  DEFAULT_CONFIG,
  PLATFORM_CHANGELOG,
  FUN_LOADING_TIPS
} from "./data";
import Navbar from "./components/Navbar";
import UploadForm from "./components/UploadForm";
import ProfileView from "./components/ProfileView";
import ConfigPanel from "./components/ConfigPanel";
import ChangelogView from "./components/ChangelogView";
import AuthModal from "./components/AuthModal";
import SetupWizard from "./components/SetupWizard";
import SettingsModal from "./components/SettingsModal";
import TwoFactorSetupModal from "./components/TwoFactorSetupModal";
import HomeView from "./components/HomeView";
import SearchView from "./components/SearchView";
import ImageProtectStudio from "./components/ImageProtectStudio";
import DevelopersView from "./components/DevelopersView";
import DonateView from "./components/DonateView";
import NetworkView from "./components/NetworkView";
import { PoisonResult } from "./utils/imagePoisoner";
import { Lock, ShieldAlert } from "lucide-react";

export default function App() {
  return (
    <BrowserRouter>
      <AppContent />
    </BrowserRouter>
  );
}

function AppContent() {
  const [searchParams] = useSearchParams();
  const searchTag = (searchParams.get("q") || "").trim().toLowerCase();

  const navigate = useNavigate();
  const location = useLocation();

  const [darkMode, setDarkMode] = useState<boolean>(() => {
    const saved = localStorage.getItem("afa_dark_mode");
    if (saved !== null) return saved === "true";
    return window.matchMedia?.("(prefers-color-scheme: dark)").matches ?? false;
  });

  useEffect(() => {
    document.documentElement.classList.toggle("dark", darkMode);
    localStorage.setItem("afa_dark_mode", String(darkMode));
  }, [darkMode]);

  const [artworks, setArtworks] = useState<Artwork[]>(() => {
    const saved = localStorage.getItem("afa_artworks");
    return saved ? JSON.parse(saved) : INITIAL_ARTWORKS;
  });

  const [profiles, setProfiles] = useState<ArtistProfile[]>(() => {
    const saved = localStorage.getItem("afa_profiles");
    return saved ? JSON.parse(saved) : INITIAL_PROFILES;
  });

  const [config, setConfig] = useState<PlatformConfig>(() => {
    const saved = localStorage.getItem("afa_config");
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return DEFAULT_CONFIG;
      }
    }
    return DEFAULT_CONFIG;
  });

  const [selectedArtistId, setSelectedArtistId] = useState<string>("");
  const [pendingPostImage, setPendingPostImage] = useState<PoisonResult | null>(null);

  const [multiSessions, setMultiSessions] = useState<UserSession[]>(() => {
    const saved = localStorage.getItem("afa_multi_sessions");
    if (saved) {
      try {
        return JSON.parse(saved);
      } catch {
        return [];
      }
    }
    return [];
  });

  const [userSession, setUserSession] = useState<UserSession>(() => {
    const saved = localStorage.getItem("afa_user_session");
    if (saved) {
      try {
        const parsed = JSON.parse(saved);
        if (parsed.type === "admin" && !parsed.artist) return { type: "guest" };
        return parsed;
      } catch {
        return { type: "guest" };
      }
    }
    return { type: "guest" };
  });

  const [isAuthModalOpen, setIsAuthModalOpen] = useState(false);
  const [isSettingsModalOpen, setIsSettingsModalOpen] = useState(false);
  const [isTwoFactorModalOpen, setIsTwoFactorModalOpen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [changelog, setChangelog] = useState<ChangelogEntry[]>(() => {
    const saved = localStorage.getItem("afa_changelog");
    if (saved) {
      try {
        const parsed = JSON.parse(saved) as ChangelogEntry[];
        if (Array.isArray(parsed) && parsed.some((e) => e.version === "v1.0")) {
          return parsed;
        }
      } catch {
        return PLATFORM_CHANGELOG;
      }
    }
    return PLATFORM_CHANGELOG;
  });

  const [loadingTips, setLoadingTips] = useState<string[]>(() => {
    const saved = localStorage.getItem("afa_loading_tips");
    return saved ? JSON.parse(saved) : FUN_LOADING_TIPS;
  });

  const [pendingOidcUser, setPendingOidcUser] = useState<{ email: string; name: string } | null>(
    null
  );
  const [dbStats, setDbStats] = useState<DatabaseStats | null>(null);
  const [remoteArtworks, setRemoteArtworks] = useState<Artwork[]>([]);

  const fetchFederationFeed = () => {
    fetch("/api/federation/feed")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data)) setRemoteArtworks(data);
      })
      .catch(() => {});
  };

  const showToast = (msg: string) => {
    setToast(msg);
    setTimeout(() => setToast(null), 2600);
  };

  useEffect(() => {
    localStorage.setItem("afa_multi_sessions", JSON.stringify(multiSessions));
  }, [multiSessions]);

  useEffect(() => {
    localStorage.setItem("afa_artworks", JSON.stringify(artworks));
  }, [artworks]);

  useEffect(() => {
    localStorage.setItem("afa_profiles", JSON.stringify(profiles));
  }, [profiles]);

  useEffect(() => {
    localStorage.setItem("afa_config", JSON.stringify(config));
  }, [config]);

  useEffect(() => {
    localStorage.setItem("afa_user_session", JSON.stringify(userSession));
  }, [userSession]);

  useEffect(() => {
    localStorage.setItem("afa_changelog", JSON.stringify(changelog));
  }, [changelog]);

  useEffect(() => {
    localStorage.setItem("afa_loading_tips", JSON.stringify(loadingTips));
  }, [loadingTips]);

  const updateUserSession = (session: UserSession) => {
    setUserSession(session);
    localStorage.setItem("afa_user_session", JSON.stringify(session));
    if (session.type !== "guest") {
      setMultiSessions((prev) => {
        const exists = prev.some((s) => s.type !== "guest" && s.artist.id === session.artist.id);
        if (exists) {
          return prev.map((s) =>
            s.type !== "guest" && s.artist.id === session.artist.id ? session : s
          );
        }
        return [...prev.slice(-4), session];
      });
    }
  };

  const fetchDbStats = () => {
    fetch("/api/db-stats")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => data && setDbStats(data))
      .catch(() => {});
  };

  const reFetchServerState = () => {
    fetchDbStats();
    fetch("/api/profiles")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data)) {
          setProfiles(data);
        }
      })
      .catch(() => {});
    fetch("/api/artworks")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data)) {
          setArtworks(data);
        }
      })
      .catch(() => {});
  };

  useEffect(() => {
    fetch("/api/config")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => data && setConfig(data))
      .catch(() => {});

    fetch("/api/auth/status", { credentials: "include" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.connected && data.user) {
          const user = data.user as ArtistProfile;
          const role = user.role === "admin" ? "admin" : "artist";
          updateUserSession({ type: role, artist: user });
        }
      })
      .catch(() => {});

    fetch("/api/profiles")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data)) setProfiles(data);
      })
      .catch(() => {});

    fetch("/api/artworks")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data)) setArtworks(data);
      })
      .catch(() => {});

    fetch("/api/changelog")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data) && data.length > 0) setChangelog(data);
      })
      .catch(() => {});

    fetch("/api/loading-tips")
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (Array.isArray(data) && data.length > 0) setLoadingTips(data);
      })
      .catch(() => {});

    fetchDbStats();
    fetchFederationFeed();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const handleLocalLogin = (
    email: string,
    name: string,
    role: "admin" | "artist" = "artist",
    profileData?: ArtistProfile
  ) => {
    const profile: ArtistProfile = profileData || {
      id: `artist_${email.toLowerCase()}`,
      name,
      email,
      bio: "Sharing art on ArtForAll.",
      joinedDate: new Date().toLocaleDateString("en-US", { month: "long", year: "numeric" }),
      verified: role === "admin",
      role,
      followers: [],
      following: []
    };

    setProfiles((prev) => {
      const idx = prev.findIndex((p) => p.id === profile.id);
      if (idx !== -1) {
        return prev.map((p, i) => (i === idx ? profile : p));
      }
      return [...prev, profile];
    });

    const finalRole = profile.role === "admin" || role === "admin" ? "admin" : "artist";
    updateUserSession({ type: finalRole, artist: profile });
    setSelectedArtistId(profile.id);
    showToast(`Signed in as ${profile.name}`);
  };

  const handleSearch = (tag: string) => {
    const trimmed = tag.trim().toLowerCase();
    if (trimmed) navigate(`/search?q=${encodeURIComponent(trimmed)}`);
    else navigate("/");
  };

  const handleAddArtwork = (newArt: Omit<Artwork, "id" | "createdAt">) => {
    const freshArt: Artwork = {
      ...newArt,
      id: `art_${Date.now()}`,
      createdAt: new Date().toISOString()
    };
    setArtworks((prev) => [freshArt, ...prev]);

    fetch("/api/artworks", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(freshArt)
    })
      .then(async (res) => {
        if (!res.ok) {
          const data = await res.json().catch(() => ({}));
          showToast(data.message || data.error || "Could not save post.");
          reFetchServerState();
        } else {
          fetchDbStats();
          showToast("Post published");
        }
      })
      .catch(() => reFetchServerState());

    navigate("/");
  };

  const handleDeleteArtwork = (id: string) => {
    setArtworks((prev) => prev.filter((a) => a.id !== id));
    fetch(`/api/artworks/${encodeURIComponent(id)}`, { method: "DELETE" })
      .then(() => fetchDbStats())
      .catch(() => reFetchServerState());
    showToast("Post deleted");
  };

  const handleToggleFeatureArtwork = (id: string) => {
    setArtworks((prev) => prev.map((a) => (a.id === id ? { ...a, featured: !a.featured } : a)));
    fetch(`/api/artworks/${encodeURIComponent(id)}/feature`, { method: "POST" }).catch(() =>
      reFetchServerState()
    );
  };

  const handleLike = (artId: string) => {
    if (userSession.type === "guest") return;
    const actorId = userSession.artist.id;
    setArtworks((prev) =>
      prev.map((a) => {
        if (a.id !== artId) return a;
        const likes = a.likes || [];
        return {
          ...a,
          likes: likes.includes(actorId) ? likes.filter((x) => x !== actorId) : [...likes, actorId]
        };
      })
    );
    fetch(`/api/artworks/${encodeURIComponent(artId)}/like`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actorId })
    }).catch(() => reFetchServerState());
  };

  const handleRepost = (artId: string) => {
    if (userSession.type === "guest") return;
    const actorId = userSession.artist.id;
    setArtworks((prev) =>
      prev.map((a) => {
        if (a.id !== artId) return a;
        const reposts = a.reposts || [];
        return {
          ...a,
          reposts: reposts.includes(actorId)
            ? reposts.filter((x) => x !== actorId)
            : [...reposts, actorId]
        };
      })
    );
    fetch(`/api/artworks/${encodeURIComponent(artId)}/repost`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actorId })
    }).catch(() => reFetchServerState());
  };

  const handleBookmark = (artId: string) => {
    if (userSession.type === "guest") return;
    const actorId = userSession.artist.id;
    setArtworks((prev) =>
      prev.map((a) => {
        if (a.id !== artId) return a;
        const bookmarks = a.bookmarks || [];
        return {
          ...a,
          bookmarks: bookmarks.includes(actorId)
            ? bookmarks.filter((x) => x !== actorId)
            : [...bookmarks, actorId]
        };
      })
    );
    fetch(`/api/artworks/${encodeURIComponent(artId)}/bookmark`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ actorId })
    }).catch(() => reFetchServerState());
  };

  const handleAddComment = async (artId: string, text: string) => {
    if (userSession.type === "guest") return;
    const author = userSession.artist;
    const authorHandle =
      author.handle || author.name.toLowerCase().replace(/[^a-z0-9]+/g, "");
    const res = await fetch(`/api/artworks/${encodeURIComponent(artId)}/comments`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        authorId: author.id,
        authorName: author.name,
        authorHandle,
        text
      })
    });
    if (res.ok) {
      const updated = await res.json();
      setArtworks((prev) => prev.map((a) => (a.id === artId ? updated : a)));
    }
  };

  const handleFollow = (targetId: string) => {
    if (userSession.type === "guest") return;
    const followerId = userSession.artist.id;
    if (targetId === followerId) return;

    fetch(`/api/profiles/${encodeURIComponent(targetId)}/follow`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ followerId })
    })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (!data) return;
        setProfiles((prev) =>
          prev.map((p) => {
            if (p.id === targetId && data.target) return data.target;
            if (p.id === followerId && data.follower) return data.follower;
            return p;
          })
        );
        if (data.follower) {
          updateUserSession({ ...userSession, artist: data.follower });
        }
      })
      .catch(() => reFetchServerState());
  };

  const handleUpdateProfile = (updated: ArtistProfile) => {
    setProfiles((prev) => prev.map((p) => (p.id === updated.id ? updated : p)));
    if (userSession.type !== "guest" && userSession.artist.id === updated.id) {
      updateUserSession({ ...userSession, artist: updated });
    }
    fetch(`/api/profiles/${encodeURIComponent(updated.id)}`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(updated)
    })
      .then(async (res) => {
        if (res.ok) {
          const clean = await res.json();
          setProfiles((prev) => prev.map((p) => (p.id === clean.id ? clean : p)));
          if (userSession.type !== "guest" && userSession.artist.id === clean.id) {
            updateUserSession({ ...userSession, artist: clean });
          }
          fetchDbStats();
        } else {
          reFetchServerState();
        }
      })
      .catch(() => reFetchServerState());
  };

  const handleCreateProfile = (newProfile: ArtistProfile) => {
    setProfiles((prev) => [...prev, newProfile]);
    fetch("/api/profiles", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(newProfile)
    })
      .then(() => {
        fetchDbStats();
        reFetchServerState();
      })
      .catch(() => reFetchServerState());
  };

  const handleVerifyProfile = (id: string, verified: boolean) => {
    setProfiles((prev) => prev.map((p) => (p.id === id ? { ...p, verified } : p)));
    fetch(`/api/profiles/${encodeURIComponent(id)}/verify`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ verified })
    }).catch(() => reFetchServerState());
  };

  const handleDeleteProfile = (id: string) => {
    setProfiles((prev) => prev.filter((p) => p.id !== id));
    setArtworks((prev) => prev.filter((a) => a.artistId !== id));
    if (selectedArtistId === id) setSelectedArtistId("");
    fetch(`/api/profiles/${encodeURIComponent(id)}`, { method: "DELETE" })
      .then(() => fetchDbStats())
      .catch(() => reFetchServerState());
  };

  const handleSignOut = () => {
    fetch("/api/auth/logout", {
      method: "POST",
      credentials: "include"
    }).catch(() => {});

    if (userSession.type !== "guest") {
      const remaining = multiSessions.filter(
        (s) => s.type !== "guest" && s.artist.id !== userSession.artist.id
      );
      setMultiSessions(remaining);
      if (remaining.length > 0) {
        updateUserSession(remaining[0]);
      } else {
        setUserSession({ type: "guest" });
        localStorage.setItem("afa_user_session", JSON.stringify({ type: "guest" }));
      }
    } else {
      setUserSession({ type: "guest" });
    }
    showToast("Signed out");
    navigate("/");
  };

  const handleSelfDeleteAccount = () => {
    if (userSession.type === "guest") return;
    const id = userSession.artist.id;
    handleDeleteProfile(id);
    handleSignOut();
  };

  const handleUpgradeDb = () => {
    fetch("/api/db-stats/upgrade", { method: "POST" })
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data?.stats) {
          setDbStats(data.stats);
          showToast("Storage limit expanded");
        }
      })
      .catch(() => {});
  };

  const visibleArtworks = useMemo(() => {
    return artworks.filter((art) => {
      const artist = profiles.find((p) => p.id === art.artistId);
      if (!artist?.isPrivate) return true;
      if (userSession.type === "admin") return true;
      return userSession.type === "artist" && userSession.artist.id === art.artistId;
    });
  }, [artworks, profiles, userSession]);

  const filteredArtworks = searchTag
    ? visibleArtworks.filter(
        (art) =>
          art.tags.some((t) => t.toLowerCase().includes(searchTag)) ||
          art.title.toLowerCase().includes(searchTag) ||
          art.description.toLowerCase().includes(searchTag) ||
          art.artistName.toLowerCase().includes(searchTag)
      )
    : visibleArtworks;

  const popularTags = useMemo(() => {
    const counts: Record<string, number> = {};
    visibleArtworks.forEach((art) => {
      art.tags.forEach((t) => {
        const key = t.trim().toLowerCase();
        if (key) counts[key] = (counts[key] || 0) + 1;
      });
    });
    return Object.keys(counts)
      .sort((a, b) => counts[b] - counts[a])
      .slice(0, 10);
  }, [visibleArtworks]);

  return (
    <div className="min-h-screen bg-[#f7f8fa] dark:bg-[#090b0f] text-[#0f1419] dark:text-[#eef0f3] font-sans flex flex-col transition-colors">
      <Navbar
        currentTab={location.pathname}
        multiSessions={multiSessions}
        onSwitchAccount={(session) => updateUserSession(session)}
        onAddAccount={() => setIsAuthModalOpen(true)}
        setCurrentTab={() => {}}
        onSearch={handleSearch}
        searchTag={searchTag}
        userSession={userSession}
        onSignOut={handleSignOut}
        onOpenAuthModal={() => setIsAuthModalOpen(true)}
        onOpenSettingsModal={() => setIsSettingsModalOpen(true)}
        onOpenTwoFactorModal={() => setIsTwoFactorModalOpen(true)}
        onionAddress={config.onionAddress}
        darkMode={darkMode}
        onToggleDarkMode={() => setDarkMode((d) => !d)}
      />

      <AuthModal
        isOpen={isAuthModalOpen}
        onClose={() => setIsAuthModalOpen(false)}
        config={config}
        profiles={profiles}
        onLocalLogin={handleLocalLogin}
        onRegisterUser={handleCreateProfile}
      />

      <TwoFactorSetupModal
        isOpen={isTwoFactorModalOpen}
        onClose={() => setIsTwoFactorModalOpen(false)}
        activeProfile={userSession.type !== "guest" ? userSession.artist : null}
        onUpdateProfile={handleUpdateProfile}
      />

      {userSession.type !== "guest" && (
        <SettingsModal
          isOpen={isSettingsModalOpen}
          onClose={() => setIsSettingsModalOpen(false)}
          activeProfile={userSession.artist}
          onUpdateProfile={handleUpdateProfile}
          onOpenTwoFactorModal={() => setIsTwoFactorModalOpen(true)}
          onDeleteAccount={handleSelfDeleteAccount}
          onRerunSetupWizard={() => {
            setPendingOidcUser({
              email: userSession.artist.email || userSession.artist.id.replace("artist_", ""),
              name: userSession.artist.name
            });
          }}
        />
      )}

      {pendingOidcUser && (
        <SetupWizard
          isOpen
          initialEmail={pendingOidcUser.email}
          initialName={pendingOidcUser.name}
          onCancel={() => setPendingOidcUser(null)}
          onComplete={(freshProfile) => {
            const role =
              userSession.type === "admin" || freshProfile.role === "admin" ? "admin" : "artist";
            const finalized: ArtistProfile = { ...freshProfile, role };
            handleUpdateProfile(finalized);
            updateUserSession({ type: role, artist: finalized });
            setPendingOidcUser(null);
            navigate(`/artists/${finalized.id}`);
          }}
        />
      )}

      {toast && (
        <div className="fixed bottom-5 left-1/2 -translate-x-1/2 z-[200] bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold px-4 py-2 rounded-full shadow-lg animate-fade-in">
          {toast}
        </div>
      )}

      <main className="flex-1 max-w-7xl w-full mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <Routes>
          <Route
            path="/"
            element={
              <HomeView
                artworks={visibleArtworks}
                remoteArtworks={remoteArtworks}
                profiles={profiles}
                popularTags={popularTags}
                userSession={userSession}
                handleSearch={handleSearch}
                onViewArtist={(artistId) => {
                  setSelectedArtistId(artistId);
                  navigate(`/artists/${artistId}`);
                }}
                onOpenAuthModal={() => setIsAuthModalOpen(true)}
                onLike={handleLike}
                onRepost={handleRepost}
                onBookmark={handleBookmark}
                onAddComment={handleAddComment}
                onDeleteArtwork={handleDeleteArtwork}
                onFollow={handleFollow}
              />
            }
          />

          <Route
            path="/protect"
            element={
              <ImageProtectStudio
                activeArtist={userSession.type !== "guest" ? userSession.artist : null}
                onOpenAuthModal={() => setIsAuthModalOpen(true)}
                onUseForPost={(res) => {
                  setPendingPostImage(res);
                  if (userSession.type === "guest") {
                    setIsAuthModalOpen(true);
                  } else {
                    navigate("/upload");
                  }
                }}
              />
            }
          />

          <Route
            path="/developers"
            element={
              <DevelopersView
                userSession={userSession}
                onOpenAuthModal={() => setIsAuthModalOpen(true)}
              />
            }
          />

          <Route path="/donate" element={<DonateView />} />

          <Route
            path="/network"
            element={
              <NetworkView
                userSession={userSession}
                onOpenAuthModal={() => setIsAuthModalOpen(true)}
                onFederationChanged={fetchFederationFeed}
              />
            }
          />

          <Route
            path="/search"
            element={
              <SearchView
                filteredArtworks={filteredArtworks}
                profiles={profiles}
                searchTag={searchTag}
                userSession={userSession}
                handleSearch={handleSearch}
                onViewArtist={(artistId) => {
                  setSelectedArtistId(artistId);
                  navigate(`/artists/${artistId}`);
                }}
                onOpenAuthModal={() => setIsAuthModalOpen(true)}
                onLike={handleLike}
                onRepost={handleRepost}
                onBookmark={handleBookmark}
                onAddComment={handleAddComment}
                onDeleteArtwork={handleDeleteArtwork}
              />
            }
          />

          <Route
            path="/upload"
            element={
              userSession.type !== "guest" ? (
                <UploadForm
                  onAddArtwork={handleAddArtwork}
                  activeArtist={userSession.artist}
                  isAdmin={userSession.type === "admin"}
                  profiles={profiles}
                  initialProtected={pendingPostImage}
                  onClearInitialProtected={() => setPendingPostImage(null)}
                />
              ) : (
                <div className="max-w-sm mx-auto text-center py-14 px-6 bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl space-y-4">
                  <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto text-slate-600 dark:text-slate-300">
                    <Lock className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                      Sign in to post
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Create a free artist account to share protected PNG artwork.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAuthModalOpen(true)}
                    className="px-5 py-2 bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold rounded-full cursor-pointer"
                  >
                    Sign in
                  </button>
                </div>
              )
            }
          />

          <Route
            path="/artists"
            element={
              <ProfileView
                profiles={profiles}
                artworks={visibleArtworks}
                selectedArtistId={selectedArtistId}
                setSelectedArtistId={setSelectedArtistId}
                userSession={userSession}
                onUpdateProfile={handleUpdateProfile}
                onFollow={handleFollow}
                onOpenAuthModal={() => setIsAuthModalOpen(true)}
                onLike={handleLike}
                onRepost={handleRepost}
                onBookmark={handleBookmark}
                onAddComment={handleAddComment}
                onDeleteArtwork={handleDeleteArtwork}
                onSearch={handleSearch}
              />
            }
          />

          <Route
            path="/artists/:id"
            element={
              <ProfileView
                profiles={profiles}
                artworks={visibleArtworks}
                selectedArtistId={selectedArtistId}
                setSelectedArtistId={setSelectedArtistId}
                userSession={userSession}
                onUpdateProfile={handleUpdateProfile}
                onFollow={handleFollow}
                onOpenAuthModal={() => setIsAuthModalOpen(true)}
                onLike={handleLike}
                onRepost={handleRepost}
                onBookmark={handleBookmark}
                onAddComment={handleAddComment}
                onDeleteArtwork={handleDeleteArtwork}
                onSearch={handleSearch}
              />
            }
          />

          <Route
            path="/profile"
            element={
              userSession.type !== "guest" ? (
                <Navigate to={`/artists/${userSession.artist.id}`} replace />
              ) : (
                <Navigate to="/artists" replace />
              )
            }
          />

          <Route
            path="/admin"
            element={
              userSession.type === "admin" ? (
                <ConfigPanel
                  config={config}
                  onUpdateConfig={(updated) => {
                    setConfig(updated);
                    fetch("/api/config", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(updated)
                    }).catch(() => {});
                  }}
                  profiles={profiles}
                  artworks={artworks}
                  onVerifyProfile={handleVerifyProfile}
                  onDeleteProfile={handleDeleteProfile}
                  onUpdateProfile={handleUpdateProfile}
                  onAddProfile={handleCreateProfile}
                  changelog={changelog}
                  onUpdateChangelog={(updated) => {
                    setChangelog(updated);
                    fetch("/api/changelog", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(updated)
                    }).catch(() => {});
                  }}
                  loadingTips={loadingTips}
                  onUpdateLoadingTips={(updated) => {
                    setLoadingTips(updated);
                    fetch("/api/loading-tips", {
                      method: "POST",
                      headers: { "Content-Type": "application/json" },
                      body: JSON.stringify(updated)
                    }).catch(() => {});
                  }}
                  dbStats={dbStats}
                  onUpgradeDb={handleUpgradeDb}
                  onDeleteArtwork={handleDeleteArtwork}
                  onToggleFeatureArtwork={handleToggleFeatureArtwork}
                />
              ) : (
                <div className="max-w-sm mx-auto text-center py-14 px-6 bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl space-y-4">
                  <div className="w-12 h-12 rounded-full bg-slate-100 dark:bg-slate-800 flex items-center justify-center mx-auto text-slate-600 dark:text-slate-300">
                    <ShieldAlert className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="font-display font-bold text-lg text-slate-900 dark:text-white">
                      Admin sign-in required
                    </h2>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Sign in with an administrator account to access this console.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setIsAuthModalOpen(true)}
                    className="px-5 py-2 bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-sm font-semibold rounded-full cursor-pointer"
                  >
                    Sign in
                  </button>
                </div>
              )
            }
          />

          <Route path="/changelog" element={<ChangelogView entries={changelog} />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </main>
    </div>
  );
}
