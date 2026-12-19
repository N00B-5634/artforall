sed -i '/userSession: UserSession;/a \  multiSessions: UserSession[];\n  onSwitchAccount: (session: UserSession) => void;\n  onAddAccount: () => void;' src/components/Navbar.tsx
sed -i '/onOpenSettingsModal: () => void;/a \  multiSessions,\n  onSwitchAccount,\n  onAddAccount' src/components/Navbar.tsx
