cat << 'INNER' > fix.txt
      keycloak.init({
        // Only run check-sso if not explicitly trying to login,
        // otherwise init might redirect before we can pass prompt: login.
        onLoad: isLoginPath ? undefined : "check-sso",
        pkceMethod: "S256",
        checkLoginIframe: false,
        redirectUri: callbackUrl
      }).then((authenticated) => {
        if (isLoginPath) {
          keycloak.login({
            redirectUri: callbackUrl,
            prompt: "login"
          });
          return;
        }
INNER
sed -i '405,420c\
'"$(cat fix.txt | sed ':a;N;$!ba;s/\n/\\n/g')"'
' src/App.tsx
