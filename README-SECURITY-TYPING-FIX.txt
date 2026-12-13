CORRECTIF SECURITY.TS — TONTINE MODULE 2

Fichier remplacé :
  src/lib/security.ts

Correction :
- RATE_LIMIT_HMAC_KEY et SESSION_PEPPER sont lus par requireSecret().
- La fonction retourne explicitement string après vérification.
- La longueur minimale reste de 32 octets UTF-8 pour chaque secret.
- Les contrôles ont lieu au chargement du module : configuration invalide => erreur explicite.
- Les fonctions keyedHash(), hashSessionToken(), newSessionToken(), sha256(),
  getClientIp() et assertSameOrigin() sont conservées.
- Aucun changement à .env, node_modules, scrypt, aux routes ou à la base Neon.

INSTALLATION SUR TERMUX
Depuis le dossier du projet :
  cd ~/tontine-module-2-starter
  cp src/lib/security.ts src/lib/security.ts.backup
  unzip -o ~/storage/downloads/tontine-security-typing-fix.zip -d .
  npm run typecheck

Le ZIP ne contient que src/lib/security.ts et ce README. Il ne remplace ni
.env ni node_modules.

IMPORTANT — portée de la vérification :
L'archive reçue a été inspectée. Le correctif élimine les deux TS2345 signalées
par typage explicite après validation. Cependant, l'environnement de contrôle
ne disposait pas des dépendances installées complètes : npm ci n'a pas abouti
dans le temps imparti et npm run typecheck a échoué avant compilation
(TS2688 : définitions de types node/pg/react absentes). Le résultat
« 0 erreur » n'a donc pas pu être certifié ici. Après extraction sur le
projet Termux avec ses node_modules existants, npm run typecheck est le test
de validation final.

Compatibilité : code Node.js natif (node:crypto, Buffer, process.env), sans
dépendance native supplémentaire ; compatible avec Node 26 et Termux.
