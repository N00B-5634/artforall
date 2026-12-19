cat << 'INNER_EOF' > replacement.txt
            {userSession.type === "guest" ? (
              <button
                onClick={onOpenAuthModal}
                className="flex items-center gap-1.5 bg-brand-primary/10 hover:bg-brand-primary/20 text-brand-primary px-3.5 py-1.5 rounded-full text-xs font-semibold transition cursor-pointer"
                id="nav-sign-in"
              >
                <LogIn className="w-3.5 h-3.5" />
                <span>Sign In</span>
              </button>            
            ) : (
              <div className="flex items-center gap-2 relative" ref={dropdownRef}>
                <button
                  onClick={() => setDropdownOpen(!dropdownOpen)}
                  className="flex items-center gap-2 bg-brand-primary/5 hover:bg-brand-primary/10 px-2.5 py-1 rounded-full border border-brand-primary/10 transition cursor-pointer"
                >
                  <span className="hidden md:inline text-[10px] font-mono">
                    Logged as: <strong className="text-brand-primary">{userSession.type === "admin" ? "Admin" : `@${userSession.artist.name.toLowerCase().replace(/\s+/g, "")}`}</strong>
                  </span>
                  <span className="md:hidden text-[10px] font-mono font-bold text-brand-primary">{userSession.type === "admin" ? "Admin" : userSession.artist.name.substring(0, 2).toUpperCase()}</span>
                  <ChevronDown className="w-3 h-3 text-brand-primary/70" />
                </button>
                
                {dropdownOpen && (
                  <div className="absolute top-full right-0 mt-2 w-56 bg-brand-bg border border-brand-primary/10 rounded-xl shadow-lg py-2 z-[100] animate-fade-in">
                    <div className="px-3 pb-2 mb-2 border-b border-brand-primary/5 text-[10px] font-mono text-brand-primary/50 uppercase tracking-wider">
                      Switch Account
                    </div>
                    
                    <div className="max-h-48 overflow-y-auto">
                      {multiSessions.filter(s => s.type !== "guest").map((session, idx) => {
                        const isActive = session.type === userSession.type && session.artist?.id === userSession.artist?.id;
                        return (
                          <button
                            key={idx}
                            onClick={() => {
                              onSwitchAccount(session);
                              setDropdownOpen(false);
                            }}
                            className={`w-full flex items-center justify-between px-3 py-2 text-xs transition cursor-pointer ${isActive ? 'bg-brand-primary/5 text-brand-primary' : 'hover:bg-slate-50 text-brand-primary/70'}`}
                          >
                            <span className="truncate max-w-[150px] font-medium">
                              {session.type === "admin" ? "Admin" : `@${session.artist.name.toLowerCase().replace(/\s+/g, "")}`}
                            </span>
                            {isActive && <Check className="w-3.5 h-3.5 text-brand-primary" />}
                          </button>
                        );
                      })}
                    </div>
                    
                    {multiSessions.length < 5 && (
                      <button
                        onClick={() => {
                          setDropdownOpen(false);
                          onAddAccount();
                        }}
                        className="w-full flex items-center gap-2 px-3 py-2 text-xs hover:bg-slate-50 text-brand-primary/80 transition cursor-pointer mt-1 border-t border-brand-primary/5"
                      >
                        <Plus className="w-3.5 h-3.5" />
                        <span>Add Account</span>
                      </button>
                    )}
                  </div>
                )}
                
                <button
                  onClick={onOpenSettingsModal}
                  className="flex items-center justify-center p-1.5 hover:bg-brand-primary/10 text-brand-primary/70 hover:text-brand-primary rounded-full transition cursor-pointer"
                  title="Account Settings & Rerun Setup"
                  id="nav-settings-btn"
                >
                  <Sliders className="w-3.5 h-3.5" />
                </button>
                <button
                  onClick={onSignOut}
                  className="flex items-center justify-center p-1.5 hover:bg-brand-primary/10 text-brand-primary/70 hover:text-brand-primary rounded-full transition cursor-pointer"
                  title="Sign Out Session"
                  id="nav-sign-out"
                >
                  <LogOut className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
INNER_EOF

# Replace lines 208 to 240
sed -i '208,240c\
'$(cat replacement.txt | sed 's/$/\\/g' | sed '$s/\\$//')'' src/components/Navbar.tsx
