MODULE 10 — MENU BURGER VERTICAL ET ICONES SVG

OBJECTIF
- Remplacer les onglets horizontaux de /gestion et /suivi par un menu vertical accessible depuis un bouton burger dans l'en-tête.
- Ajouter une animation d'ouverture/fermeture douce, avec fermeture après sélection et touche Echap.
- Ajouter des icônes SVG intégrées, sans dépendance externe, aux éléments de navigation et aux actions principales.
- Adapter le menu et les actions aux écrans Android/mobile et aux grands écrans, en thèmes clair et sombre.

FICHIERS DU PATCH
- src/app/gestion/page.tsx
- src/app/suivi/page.tsx
- src/app/globals.css
- README-MODULE-10.txt

INSTALLATION TERMUX
Télécharger tontine-module-10-patch.zip dans le dossier Downloads, puis :

  cd ~/tontine-module-2-starter
  cp -a . ../tontine-backup-module10
  unzip -o ~/storage/downloads/tontine-module-10-patch.zip -d .
  npm run typecheck
  npm run dev

Adapter uniquement le chemin du ZIP si nécessaire.

UTILISATION
- Cliquer sur « Menu » dans l'en-tête de /gestion ou /suivi.
- Choisir un espace dans la liste verticale. Le menu se ferme automatiquement.
- La touche Echap ferme également le menu.
- Le thème clair/sombre, les exports et l'actualisation restent disponibles dans l'en-tête.

NEON / SQL
- Aucune migration SQL n'est nécessaire.
- Aucune table ou colonne n'est ajoutée.

PRÉSERVATION
- Authentification, cookies HttpOnly, scrypt et contrôles d'accès inchangés.
- Migrations 004 à 007 inchangées.
- Append-only, transactions financières et stockage BYTEA des preuves inchangés.
- Aucun changement à .env, node_modules, package.json ou package-lock.json.
- Aucun paquet ou service externe ajouté. Les icônes sont des SVG inline.
- Compatible avec Next.js 15 / React client et Node 26.

CONTRÔLES
1. Ouvrir le menu sur /gestion et vérifier les six espaces.
2. Sélectionner chaque espace et vérifier que le menu se ferme.
3. Ouvrir le menu sur /suivi et vérifier les cinq espaces.
4. Fermer avec le bouton burger puis avec Echap.
5. Vérifier icônes et contraste en thème clair et sombre.
6. Vérifier l'affichage en largeur téléphone et grand écran.
7. Confirmer que les exports, la roulette, les formulaires et la présence restent fonctionnels.

AUCUNE MIGRATION SQL N'EST À EXÉCUTER.
