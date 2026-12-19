/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

import React, { useState, useEffect, useRef } from "react";
import { Search, Sun, Moon, LogOut, Settings, ShieldCheck, Plus, Check, ChevronDown, Menu, X, Code2, Sparkles } from "lucide-react";
import { UserSession } from "../types";
import { useNavigate, useLocation } from "react-router-dom";
import UserAvatar from "./UserAvatar";

interface NavbarProps {
  currentTab: string;
  setCurrentTab: (tab: string) => void;
  onSearch: (tag: string) => void;
  searchTag: string;
  userSession: UserSession;
  multiSessions: UserSession[];
  onSwitchAccount: (session: UserSession) => void;
  onAddAccount: () => void;
  onSignOut: () => void;
  onOpenAuthModal: () => void;
  onOpenSettingsModal: () => void;
  onOpenTwoFactorModal?: () => void;
  onionAddress?: string;
  darkMode: boolean;
  onToggleDarkMode: () => void;
}

export default function Navbar({
  onSearch,
  searchTag,
  userSession,
  multiSessions,
  onSwitchAccount,
  onAddAccount,
  onSignOut,
  onOpenAuthModal,
  onOpenSettingsModal,
  onOpenTwoFactorModal,
  onionAddress,
  darkMode,
  onToggleDarkMode
}: NavbarProps) {
  const [inputVal, setInputVal] = useState(searchTag);
  const [menuOpen, setMenuOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [isOnionActive, setIsOnionActive] = useState(false);
  const [showOnionModal, setShowOnionModal] = useState(false);

  const navigate = useNavigate();
  const location = useLocation();
  const dropdownRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const hostname = window.location.hostname.toLowerCase();
    const search = window.location.search.toLowerCase();
    const isRealOnion = hostname.endsWith(".onion") || hostname.includes(".onion");
    const isParamOnion = search.includes("onion=true") || search.includes("tor=true");
    const isConfiguredOnion = Boolean(onionAddress && hostname.includes(onionAddress.split(".")[0]));
    setIsOnionActive(isRealOnion || isParamOnion || isConfiguredOnion);
  }, [onionAddress]);

  useEffect(() => {
    setInputVal(searchTag);
  }, [searchTag]);

  useEffect(() => {
    const handleClickOutside = (event: MouseEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    document.addEventListener("mousedown", handleClickOutside);
    return () => document.removeEventListener("mousedown", handleClickOutside);
  }, []);

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onSearch(inputVal);
    setMobileMenuOpen(false);
  };

  const navLinkClass = (active: boolean) =>
    `text-sm font-medium transition-colors whitespace-nowrap shrink-0 cursor-pointer pb-1 border-b-2 ${
      active
        ? "text-slate-900 dark:text-white border-blue-600"
        : "text-slate-600 dark:text-slate-400 border-transparent hover:text-slate-900 dark:hover:text-white"
    }`;

  const isFeed = location.pathname === "/" || location.pathname === "/home";
  const isProtect = location.pathname === "/protect";
  const isArtists = location.pathname.startsWith("/artists") || location.pathname === "/profile";
  const isNetwork = location.pathname === "/network";
  const isDonate = location.pathname === "/donate";
  const isAdmin = location.pathname === "/admin";

  return (
    <header className="sticky top-0 z-50 bg-white/90 dark:bg-[#090b0f]/90 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800/80">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 h-14 flex items-center justify-between gap-8">
        {/* Zone 1: Single-line Brand Wordmark */}
        <button
          type="button"
          onClick={() => {
            setInputVal("");
            onSearch("");
            navigate("/");
          }}
          className="font-display text-lg font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer"
          id="brand-logo"
        >
          ArtForAll
        </button>

        {/* Zone 2: Effortless 5-item navigation */}
        <nav className="hidden md:flex items-center gap-6">
          <button type="button" onClick={() => navigate("/")} className={navLinkClass(isFeed)} id="nav-home">
            Feed
          </button>
          <button type="button" onClick={() => navigate("/protect")} className={navLinkClass(isProtect)} id="nav-protect">
            Protect
          </button>
          <button type="button" onClick={() => navigate("/artists")} className={navLinkClass(isArtists)} id="nav-profile">
            Artists
          </button>
          <button type="button" onClick={() => navigate("/network")} className={navLinkClass(isNetwork)} id="nav-network">
            Network
          </button>
          <button type="button" onClick={() => navigate("/donate")} className={navLinkClass(isDonate)} id="nav-donate">
            Donate
          </button>
          {userSession.type === "admin" && (
            <button type="button" onClick={() => navigate("/admin")} className={navLinkClass(isAdmin)} id="nav-config">
              Admin
            </button>
          )}
        </nav>

        {/* Zone 3: Primary action + compact account controls */}
        <div className="flex items-center gap-2.5 shrink-0">
          {isOnionActive && (
            <button
              type="button"
              onClick={() => setShowOnionModal(true)}
              className="hidden sm:inline-flex items-center text-xs font-medium text-emerald-700 dark:text-emerald-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
              title="Connected via Tor hidden service"
              id="tor-onion-header-badge"
            >
              Tor Mode
            </button>
          )}

          <button
            type="button"
            onClick={onToggleDarkMode}
            className="p-2 rounded-full text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
            aria-label={darkMode ? "Switch to light mode" : "Switch to dark mode"}
          >
            {darkMode ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {userSession.type === "guest" ? (
            <button
              type="button"
              onClick={onOpenAuthModal}
              className="px-4 py-1.5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold rounded-full hover:opacity-90 transition-opacity whitespace-nowrap shrink-0 cursor-pointer"
              id="nav-sign-in"
            >
              Sign in
            </button>
          ) : (
            <div className="flex items-center gap-2 relative" ref={dropdownRef}>
              <button
                type="button"
                onClick={() => navigate("/upload")}
                className="hidden sm:inline-flex items-center gap-1.5 px-4 py-1.5 bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold rounded-full transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                id="nav-upload"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Post art</span>
              </button>

              <button
                type="button"
                onClick={() => setMenuOpen(!menuOpen)}
                className="flex items-center gap-1.5 p-0.5 pr-1.5 rounded-full hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer shrink-0"
                aria-label="Account menu"
              >
                <UserAvatar name={userSession.artist.name} avatarUrl={userSession.artist.avatarUrl} size="sm" />
                <ChevronDown className="w-3.5 h-3.5 text-slate-500" />
              </button>

              {menuOpen && (
                <div className="absolute right-0 top-full mt-2 w-56 bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-xl shadow-lg py-1.5 z-[100] animate-fade-in">
                  <div className="px-3.5 py-2 border-b border-slate-100 dark:border-slate-800">
                    <p className="text-sm font-semibold text-slate-900 dark:text-white truncate">{userSession.artist.name}</p>
                    <p className="text-xs text-slate-500 truncate">
                      @{userSession.artist.handle || userSession.artist.name.toLowerCase().replace(/\s+/g, "")}
                    </p>
                  </div>

                  {multiSessions.filter((s) => s.type !== "guest").length > 1 && (
                    <div className="py-1 border-b border-slate-100 dark:border-slate-800">
                      {multiSessions
                        .filter((s) => s.type !== "guest")
                        .map((s, idx) => {
                          const active = s.artist.id === userSession.artist.id;
                          return (
                            <button
                              key={idx}
                              type="button"
                              onClick={() => {
                                onSwitchAccount(s);
                                setMenuOpen(false);
                              }}
                              className="w-full flex items-center justify-between px-3.5 py-2 text-xs text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                            >
                              <span className="truncate">{s.artist.name}</span>
                              {active && <Check className="w-3.5 h-3.5 text-blue-600 shrink-0" />}
                            </button>
                          );
                        })}
                    </div>
                  )}

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      navigate(`/artists/${userSession.artist.id}`);
                    }}
                    className="w-full text-left px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                  >
                    My profile
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      setMenuOpen(false);
                      onOpenSettingsModal();
                    }}
                    className="w-full flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                    id="nav-settings-btn"
                  >
                    <Settings className="w-3.5 h-3.5" />
                    <span>Account settings</span>
                  </button>

                  {onOpenTwoFactorModal && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onOpenTwoFactorModal();
                      }}
                      className="w-full flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                      id="nav-2fa-btn"
                    >
                      <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Two-factor security</span>
                    </button>
                  )}

                  {multiSessions.length < 5 && (
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onAddAccount();
                      }}
                      className="w-full flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add another account</span>
                    </button>
                  )}

                  <div className="border-t border-slate-100 dark:border-slate-800 my-1 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        navigate("/developers");
                      }}
                      className="w-full flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                    >
                      <Code2 className="w-3.5 h-3.5 text-slate-500" />
                      <span>Developers (Open Source)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        navigate("/changelog");
                      }}
                      className="w-full flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800/60 cursor-pointer"
                    >
                      <Sparkles className="w-3.5 h-3.5 text-slate-500" />
                      <span>What&apos;s new</span>
                    </button>
                  </div>

                  <div className="border-t border-slate-100 dark:border-slate-800 mt-1 pt-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMenuOpen(false);
                        onSignOut();
                      }}
                      className="w-full flex items-center gap-2 px-3.5 py-2 text-xs font-medium text-rose-600 dark:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/30 cursor-pointer"
                      id="nav-sign-out"
                    >
                      <LogOut className="w-3.5 h-3.5" />
                      <span>Sign out</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          <button
            type="button"
            onClick={() => setMobileMenuOpen(!mobileMenuOpen)}
            className="md:hidden p-2 rounded-full text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
            aria-label="Toggle menu"
          >
            {mobileMenuOpen ? <X className="w-5 h-5" /> : <Menu className="w-5 h-5" />}
          </button>
        </div>
      </div>

      {/* Mobile Drawer */}
      {mobileMenuOpen && (
        <div className="md:hidden border-t border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0b0e11] px-4 py-3 space-y-3">
          <form onSubmit={handleSubmit} className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="Search art or tags..."
              value={inputVal}
              onChange={(e) => setInputVal(e.target.value)}
              className="w-full pl-9 pr-4 py-2 text-sm bg-slate-100 dark:bg-slate-900 rounded-full text-slate-900 dark:text-white focus:outline-none"
            />
          </form>
          <div className="flex flex-col space-y-1 text-sm font-medium">
            <button type="button" onClick={() => { navigate("/"); setMobileMenuOpen(false); }} className="text-left py-2 text-slate-800 dark:text-slate-200">Feed</button>
            <button type="button" onClick={() => { navigate("/protect"); setMobileMenuOpen(false); }} className="text-left py-2 text-slate-800 dark:text-slate-200">Protect Image</button>
            <button type="button" onClick={() => { navigate("/artists"); setMobileMenuOpen(false); }} className="text-left py-2 text-slate-800 dark:text-slate-200">Artists</button>
            <button type="button" onClick={() => { navigate("/network"); setMobileMenuOpen(false); }} className="text-left py-2 text-slate-800 dark:text-slate-200">Network</button>
            <button type="button" onClick={() => { navigate("/donate"); setMobileMenuOpen(false); }} className="text-left py-2 text-slate-800 dark:text-slate-200">Donate</button>
            <button type="button" onClick={() => { navigate("/developers"); setMobileMenuOpen(false); }} className="text-left py-2 text-slate-600 dark:text-slate-400">Developers (Open Source)</button>
            <button type="button" onClick={() => { navigate("/changelog"); setMobileMenuOpen(false); }} className="text-left py-2 text-slate-600 dark:text-slate-400">What&apos;s new</button>
            {userSession.type !== "guest" && (
              <button type="button" onClick={() => { navigate("/upload"); setMobileMenuOpen(false); }} className="text-left py-2 text-blue-600 font-semibold">Post art</button>
            )}
            {userSession.type === "admin" && (
              <button type="button" onClick={() => { navigate("/admin"); setMobileMenuOpen(false); }} className="text-left py-2 text-slate-800 dark:text-slate-200">Admin</button>
            )}
          </div>
        </div>
      )}

      {/* Onion privacy modal */}
      {showOnionModal && (
        <div className="fixed inset-0 z-[100] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4 animate-fade-in">
          <div className="bg-white dark:bg-[#14171c] border border-slate-200 dark:border-slate-800 rounded-2xl p-6 max-w-sm w-full space-y-4 shadow-xl">
            <div className="flex items-start justify-between">
              <div>
                <h4 className="font-display text-base font-bold text-slate-900 dark:text-white">Tor / Onion Mode Active</h4>
                <p className="text-xs text-emerald-600 dark:text-emerald-400 mt-0.5">Private onion connection verified</p>
              </div>
              <button type="button" onClick={() => setShowOnionModal(false)} className="text-slate-400 hover:text-slate-600 cursor-pointer">
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
              You are browsing through the ArtForAll .onion address. Your traffic stays encrypted inside the Tor network.
            </p>
            {onionAddress && (
              <p className="text-[11px] font-mono bg-slate-100 dark:bg-slate-900 p-2.5 rounded-lg break-all text-slate-700 dark:text-slate-300">
                {onionAddress}
              </p>
            )}
            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setShowOnionModal(false)}
                className="px-4 py-1.5 bg-slate-900 dark:bg-white text-white dark:text-slate-900 text-xs font-semibold rounded-full cursor-pointer"
              >
                Got it
              </button>
            </div>
          </div>
        </div>
      )}
    </header>
  );
}
