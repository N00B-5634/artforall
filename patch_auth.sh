cat << 'INNER' > fix.txt
        onAddAccount={() => {
          // Force Keycloak and downstream Identity Providers (like Google) 
          // to show the login screen so the user can log in as a different user.
          const callbackUrl = window.location.origin + "/callback";
          const keycloak = new Keycloak({
            url: `https://${config.keycloakAuthUrl}`,
            realm: config.keycloakRealm,
            clientId: config.keycloakClientId
          });
          // Omitting onLoad prevents automatic redirect so we can manually call login with prompt: login
          keycloak.init({ pkceMethod: "S256", redirectUri: callbackUrl, checkLoginIframe: false }).then(() => {
            keycloak.login({ prompt: "login", redirectUri: callbackUrl });
          });
        }}
INNER
sed -i '694,706c\
'"$(cat fix.txt | sed ':a;N;$!ba;s/\n/\\n/g')"'
' src/App.tsx
