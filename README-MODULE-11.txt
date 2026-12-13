MODULE 11 — PREPARATION VERCEL HOBBY ET LOGO BYTEA
=================================================

Contenu
-------
- Bouton burger place dans le haut du header de /gestion et /suivi.
- Menu vertical ferme par selection, clic exterieur ou touche Echap.
- Nom du site agrandi et contrasté en clair/sombre.
- Import direct de logo JPEG, PNG ou WebP avec aperçu.
- Versions de logo stockees en PostgreSQL BYTEA, append-only.
- Lecture du logo par /api/site/logo, authentifiee, avec SHA-256 verifie.
- SSE desactive proprement sur Vercel (HTTP 204, sans LISTEN persistant).
- Repli de synchronisation : 45 secondes pour /gestion et /suivi,
  60 secondes pour le rafraichissement du branding sur l'accueil.
  Les intervalles sont suspendus lorsque l'onglet est masque.
- Une seule requete de rafraichissement a la fois ; erreurs reseau absorbees
  jusqu'au prochain cycle planifie. EventSource est ferme au premier echec.

Limites de l'import du logo
---------------------------
- JPEG, PNG, WebP uniquement (type verifie par signature, pas par extension).
- 2 Mo maximum.
- 2048 x 2048 pixels maximum, et 4 megapixels maximum.
- Empreinte SHA-256 calculee a l'import et reverifiee a la lecture.
- Les anciennes versions ne sont ni mises a jour ni supprimees.\nL'administrateur peut consulter chaque version via une route authentifiee.
- Aucun fichier n'est place dans public/ ou sur le systeme de fichiers.
- Route de lecture reservee aux sessions authentifiees (administrateur ou
  membre actif rattache au groupe).

Migration Neon
--------------
Executer UNE SEULE FOIS sql/008_site_logo_versions.sql dans Neon :
projet existant > base neondb > SQL Editor.

Ne pas relancer les migrations 001 a 007.
La migration 008 ajoute uniquement tontine.site_logo_versions et ses
index/triggers append-only et notification temps reel.

Installation Termux
-------------------
Depuis le dossier du projet :

  cd ~/tontine-module-2-starter
  cp -a . ../tontine-backup-module11
  unzip -o ~/storage/downloads/tontine-module-11-patch.zip -d .
  npm run typecheck
  npm run build

Apres la migration 008, lancer :
  npm run dev

Aucun changement de .env, node_modules, package.json ou package-lock.json.
L'authentification, les cookies HttpOnly, scrypt, les tables financieres,
les preuves de cotisation/ramassage et leurs limites restent inchanges.

Comportement Vercel Hobby
-------------------------
Quand VERCEL=1, /api/realtime/events valide la session puis retourne HTTP 204.
Aucune connexion LISTEN/NOTIFY persistante n'est creee. EventSource s'arrete,
et les pages utilisent un rafraichissement HTTP espace de 45 secondes
uniquement lorsque l'onglet est visible. La page d'accueil rafraichit le
branding toutes les 60 secondes. Les requetes simultanees sont dedupliquees.

Hors Vercel, LISTEN/NOTIFY reste disponible. Les reconnexions sont exponentielles
(5 secondes au depart, plafond 60 secondes) et ne sont pas planifiees sans
abonne actif.

Tests a effectuer
-----------------
1. npm run typecheck puis npm run build dans Termux.
2. Executer la migration 008 une seule fois dans Neon.
3. Connecte en administrateur, importer un logo PNG/JPEG/WebP valide.
4. Tester un fichier renomme .jpg mais dont le contenu n'est pas une image.
5. Tester un fichier de plus de 2 Mo et une image depassant les dimensions.
6. Verifier le logo dans /gestion, /suivi et l'accueil apres connexion.
7. Verifier que l'historique affiche plusieurs versions apres deux imports.
8. Tester GET /api/site/logo sans session (401) puis avec un membre actif
   (200) et avec un membre suspendu/archivé (403).
9. Sur Vercel Preview/Production, verifier /api/realtime/events renvoie 204,
   puis verifier que les donnees se rafraichissent au plus tard au prochain
   intervalle visible.
10. Masquer l'onglet plus de 60 secondes : aucun polling ne doit continuer.
11. Revenir sur l'onglet : un rafraichissement unique doit partir.
12. Confirmer que le tirage et toutes les écritures financières restent
    exclusivement pilotés par les routes serveur.
