MODULE 08 — THEME, PDF PROFESSIONNELS ET ROULETTE VISIBLE

Fichiers remplacés :
- src/app/gestion/page.tsx
- src/app/suivi/page.tsx
- src/app/globals.css
- src/app/api/export/pdf/route.ts

AUCUNE MIGRATION SQL.
Aucune modification de .env, node_modules, package.json, package-lock.json,
route d'authentification, cookies HttpOnly, scrypt ou des migrations 004 à 007.

INSTALLATION TERMUX
1. Télécharger tontine-module-08-patch.zip dans ~/storage/downloads.
2. Exécuter :
   cd ~/tontine-module-2-starter
   cp -a . ../tontine-backup-module08
   unzip -o ~/storage/downloads/tontine-module-08-patch.zip -d .
   npm run typecheck
   npm run dev

NEON
Aucune commande SQL à exécuter. Les migrations 004, 005, 006 et 007 restent inchangées.

CHANGEMENTS
- Thème clair/sombre persistant sur /gestion et /suivi, partagé avec la préférence
  tontine-theme déjà utilisée par l'accueil. Les variables de couleurs du registre
  suivent les couleurs du thème actif.
- PDF A4 structuré avec bandeau d'identité, groupe, agent, type de document,
  date/heure locale Africa/Porto-Novo, titres de sections, pagination et pied de page.
  Encodage WinAnsi pour les caractères français et les séparateurs usuels ; les
  caractères non représentables sont translittérés/neutralisés, jamais remplacés
  systématiquement par des points d'interrogation.
- Les PDF reprennent les détails de reçus et les noms de preuves jointes transmis
  dans le texte source. Les informations d'identité sont relues côté serveur depuis
  PostgreSQL.
- Ouverture d'un cycle : message de confirmation, sélection du nouveau cycle et
  actualisation de la liste.
- Roulette visible en permanence dans les espaces gestion et suivi, y compris
  avant le premier tirage ou lorsque le groupe a peu de membres.
- Les CSV membre incluent aussi le nom des preuves disponibles.

VALIDATIONS EFFECTUÉES À LA PRÉPARATION
- Transpilation TypeScript/TSX des 3 fichiers TS/TSX modifiés : aucune erreur de syntaxe.
- PDF de test accentué vérifié avec pdfinfo et pdftotext ; PDF multipage A4 généré.
- Le typecheck complet doit être exécuté dans Termux avec les dépendances locales.
