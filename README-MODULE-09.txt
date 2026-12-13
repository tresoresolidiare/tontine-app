MODULE 09 — ROULETTE SVG ET NAVIGATION PAR ESPACES

OBJECTIF
- Remplacer la petite roulette décorative par une roue SVG nette et redimensionnable.
- Afficher les noms des participants du cycle, avec des segments de couleurs distinctes.
- Garder un pointeur fixe en haut de la roue ; le gagnant est aligné sous ce pointeur à l'arrêt.
- Reprendre la progression depuis animation_started_at / animation_duration_ms et l'horloge serveur déjà synchronisée.
- Ajouter une navigation par onglets dans /gestion et /suivi.

FICHIERS DU PATCH
- src/components/roulette-wheel.tsx (nouveau composant SVG)
- src/app/gestion/page.tsx
- src/app/suivi/page.tsx
- src/app/api/member/overview/route.ts
- src/app/globals.css

INSTALLATION TERMUX
1. Télécharger tontine-module-09-patch.zip dans le dossier Downloads du téléphone.
2. Exécuter :

   cd ~/tontine-module-2-starter
   cp -a . ../tontine-backup-module09
   unzip -o ~/storage/downloads/tontine-module-09-patch.zip -d .
   npm run typecheck
   npm run dev

Adapter uniquement le chemin du ZIP si Android l'a enregistré ailleurs.

NEON / SQL
- Aucune migration SQL n'est nécessaire.
- Aucune table ni colonne n'est ajoutée.
- Les migrations 004, 005, 006 et 007 restent inchangées.

COMPATIBILITÉ ET PRÉSERVATION
- Aucun changement d'authentification, de cookies HttpOnly, de scrypt ou des contrôles d'accès.
- Aucun changement au registre append-only ni au stockage BYTEA des preuves.
- Aucun changement à .env, node_modules, package.json ou package-lock.json.
- Aucun nouvel ajout de dépendance.
- Compatible avec le composant client React/Next.js 15 et les navigateurs mobiles récents.

CONTRÔLES À EFFECTUER
1. Ouvrir /gestion puis l'onglet « Cycles & Roulette » : vérifier les noms, couleurs, le pointeur supérieur et le centre de la roue.
2. Ouvrir /suivi puis « Roulette du groupe » avec un autre compte membre : vérifier la même liste et le même gagnant.
3. Lancer un tirage et ouvrir /suivi pendant l'animation : la roue doit reprendre la progression serveur.
4. Recharger la page pendant l'animation : elle doit se repositionner sur la progression correspondant aux timestamps serveur.
5. Vérifier l'alignement du gagnant sous la flèche après la fin de l'animation.
6. Tester un cycle avec un seul membre, deux membres et plusieurs membres.
7. Tester chaque onglet sur un téléphone et sur un grand écran.
8. Confirmer que cotisations, ramassages, parts, régularisations, preuves, exports et présence continuent de fonctionner.

NOTE TECHNIQUE
Le gagnant et le résultat du tirage restent exclusivement déterminés et enregistrés par le backend. La roue est une représentation visuelle synchronisée à partir du tirage déjà persisté ; elle ne réalise aucun tirage aléatoire côté navigateur.
