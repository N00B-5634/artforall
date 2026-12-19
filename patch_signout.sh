cat << 'INNER_EOF' > replacement_signout.txt
  const handleSignOut = () => {
    if (userSession.type !== "guest") {
      const remaining = multiSessions.filter(s => s.type !== "guest" && s.artist.id !== userSession.artist.id);
      setMultiSessions(remaining);
      if (remaining.length > 0) {
        setUserSession(remaining[0]);
        localStorage.setItem("afa_user_session", JSON.stringify(remaining[0]));
      } else {
        setUserSession({ type: "guest" });
        localStorage.setItem("afa_user_session", JSON.stringify({ type: "guest" }));
      }
    } else {
      setUserSession({ type: "guest" });
      localStorage.setItem("afa_user_session", JSON.stringify({ type: "guest" }));
    }
    triggerLoading("Signing out...");
    navigate("/");
  };
INNER_EOF

sed -i '638,642c\
'"$(cat replacement_signout.txt | sed ':a;N;$!ba;s/\n/\\n/g')"'
' src/App.tsx
