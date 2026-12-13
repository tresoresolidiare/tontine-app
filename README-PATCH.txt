Correctif diagnostic login et origine — Termux / Node 26

Fichiers à remplacer :
- src/app/api/auth/login/route.ts
- src/lib/security.ts
- src/app/api/auth/register/route.ts (gestion APP_ORIGIN mal configuré)
- src/app/api/admin/otp/route.ts (gestion APP_ORIGIN mal configuré)
- src/app/api/auth/logout/route.ts (statuts origine/configuration/erreur serveur)

Aucun changement à .env, package.json, package-lock.json, node_modules ou Neon.
Aucune dépendance native ajoutée. Le hachage reste scrypt via node:crypto.

Après extraction :
  npm run typecheck
  npm run dev

Diagnostic login : une erreur inattendue répond HTTP 500 avec requestId et stage.
Le terminal Next.js affiche le détail serveur avec le même requestId. Les détails
internes ne sont jamais renvoyés au navigateur. Ne partage jamais .env, mot de
passe, cookie, OTP, hash ou chaîne DATABASE_URL.

APP_ORIGIN doit être une origine sans chemin, par exemple http://localhost:3000.
Ouvre exactement http://localhost:3000 si APP_ORIGIN est réglé sur localhost.
