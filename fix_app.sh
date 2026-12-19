sed -i '409,410c\        redirectUri: callbackUrl' src/App.tsx
sed -i '698,699c\          keycloak.init({ onLoad: "check-sso", pkceMethod: "S256", redirectUri: callbackUrl, checkLoginIframe: false }).then(() => {' src/App.tsx
sed -i '700,701c\            keycloak.login({ prompt: "login", redirectUri: callbackUrl });' src/App.tsx
