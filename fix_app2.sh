cat << 'INNER_EOF' > fix.txt
        onAddAccount={() => {
          const callbackUrl = window.location.origin + "/callback";
          const keycloak = new Keycloak({
            url: `https://${config.keycloakAuthUrl}`,
            realm: config.keycloakRealm,
            clientId: config.keycloakClientId
          });
          keycloak.init({ onLoad: "check-sso", pkceMethod: "S256", redirectUri: callbackUrl, checkLoginIframe: false }).then(() => {
            keycloak.login({ prompt: "login", redirectUri: callbackUrl });
          });
        }}
INNER_EOF
sed -i '691,701c\
'"$(cat fix.txt | sed ':a;N;$!ba;s/\n/\\n/g')"'
' src/App.tsx
